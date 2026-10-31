-- =============================================================================
-- Hemera: partner verification documents
--
--   E-Chop:  CAC certificate, Tax ID (TIN), representative's NIN, utility bill
--   E-Wash:  CAC certificate, utility bill, NIN — students: student ID card (CAC optional)
--
-- The partner uploads them in Hemera Business (Profile → Verification documents). After sending,
-- they can't open them again; they only see "Under review", "Account activated", or "Not approved"
-- with the reason (then they send them again). Hemera reviews them in admin.
--   • An E-Chop store can only be approved after the documents are approved.
--   • A new E-Wash partner can only be approved after the documents are approved.
-- Files go to a private storage bucket (partner-docs): partners can upload, nobody can read them
-- except the admin backend. Safe to run more than once.
-- =============================================================================

alter table public.vendors add column if not exists verification_status       text not null default 'not_submitted';
alter table public.vendors add column if not exists verification_note         text;
alter table public.vendors add column if not exists verification_submitted_at timestamptz;
alter table public.vendors add column if not exists verification_reviewed_at  timestamptz;
alter table public.vendors add column if not exists is_student                boolean not null default false;
do $$ begin
  alter table public.vendors add constraint vendors_verification_status_valid
    check (verification_status in ('not_submitted', 'pending', 'approved', 'rejected'));
exception when duplicate_object then null; end $$;

create table if not exists public.partner_documents (
  id         uuid primary key default gen_random_uuid(),
  vendor_id  uuid not null references public.vendors (id) on delete cascade,
  doc_type   text not null check (doc_type in ('cac', 'tin', 'nin', 'utility', 'student_id')),
  file_path  text not null,
  doc_number text,
  created_at timestamptz not null default now(),
  unique (vendor_id, doc_type)
);
alter table public.partner_documents enable row level security;   -- no policies: admin backend only
revoke all on public.partner_documents from anon, authenticated;

-- Private bucket. Partners may only upload into their own folder (<vendor id>/...), never read.
insert into storage.buckets (id, name, public) values ('partner-docs', 'partner-docs', false)
on conflict (id) do update set public = false;

drop policy if exists "Partners upload their own verification documents" on storage.objects;
create policy "Partners upload their own verification documents"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'partner-docs'
    and (storage.foldername(name))[1] in (select v.id::text from public.vendors v where v.user_id = auth.uid())
  );

-- What each kind of partner must send.
create or replace function public.hemera_required_documents(p_category text, p_student boolean)
returns text[] language sql immutable as $$
  select case
    when lower(coalesce(p_category, '')) like '%wash%' then
      case when coalesce(p_student, false) then array['utility', 'nin', 'student_id']
           else array['cac', 'utility', 'nin'] end
    else array['cac', 'tin', 'nin', 'utility']
  end;
$$;

-- Partner: send the documents (files already uploaded to partner-docs/<vendor id>/...).
-- p_docs = [{ "type": "cac", "path": "<vendor id>/cac-123.jpg", "number": null }, ...]
create or replace function public.hemera_submit_verification(p_docs jsonb, p_is_student boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v        public.vendors%rowtype;
  d        jsonb;
  t        text;
  needed   text[];
  got      text[] := '{}';
begin
  select * into v from public.vendors where user_id = auth.uid() and deleted_at is null;
  if not found then raise exception 'not_found: Partner account not found.'; end if;
  if v.verification_status = 'pending' then raise exception 'pending: Your documents are already being reviewed.'; end if;
  if v.verification_status = 'approved' then raise exception 'approved: Your account is already activated.'; end if;

  needed := public.hemera_required_documents(v.category, p_is_student);
  for d in select * from jsonb_array_elements(coalesce(p_docs, '[]'::jsonb)) loop
    t := d->>'type';
    if t is null or not (t = any (array['cac', 'tin', 'nin', 'utility', 'student_id'])) then continue; end if;
    if coalesce(d->>'path', '') not like v.id::text || '/%' then
      raise exception 'bad_file: A document was not uploaded correctly. Please try again.';
    end if;
    if t in ('tin', 'nin') and length(regexp_replace(coalesce(d->>'number', ''), '\D', '', 'g')) < 8 then
      raise exception 'number: Enter the % number.', case t when 'tin' then 'Tax ID (TIN)' else 'NIN' end;
    end if;
    insert into public.partner_documents (vendor_id, doc_type, file_path, doc_number)
    values (v.id, t, d->>'path', nullif(trim(coalesce(d->>'number', '')), ''))
    on conflict (vendor_id, doc_type) do update
      set file_path = excluded.file_path, doc_number = excluded.doc_number, created_at = now();
    got := got || t;
  end loop;

  foreach t in array needed loop
    if not (t = any (got)) and not exists (select 1 from public.partner_documents where vendor_id = v.id and doc_type = t) then
      raise exception 'missing: Please add your %.', case t
        when 'cac' then 'CAC certificate' when 'tin' then 'Tax ID (TIN)' when 'nin' then 'NIN'
        when 'utility' then 'utility bill' else 'student ID card' end;
    end if;
  end loop;

  update public.vendors
     set verification_status = 'pending', verification_note = null, is_student = coalesce(p_is_student, false),
         verification_submitted_at = now(), verification_reviewed_at = null
   where id = v.id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.hemera_submit_verification(jsonb, boolean) from public, anon;
grant execute on function public.hemera_submit_verification(jsonb, boolean) to authenticated;

-- Partner: what to show (never the files themselves).
create or replace function public.hemera_my_verification()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'status', v.verification_status, 'note', v.verification_note, 'is_student', v.is_student,
    'category', v.category, 'submitted_at', v.verification_submitted_at, 'reviewed_at', v.verification_reviewed_at)
  from public.vendors v where v.user_id = auth.uid() and v.deleted_at is null limit 1;
$$;
revoke execute on function public.hemera_my_verification() from public, anon;
grant execute on function public.hemera_my_verification() to authenticated;

-- The app can't change verification fields itself (only through the function above, or admin).
create or replace function public.vendors_guard_verification()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('authenticated', 'anon') and (
       new.verification_status is distinct from old.verification_status
    or new.verification_note is distinct from old.verification_note
    or new.verification_reviewed_at is distinct from old.verification_reviewed_at
    or new.is_student is distinct from old.is_student) then
    raise exception 'not_allowed: Verification is handled by Hemera.';
  end if;

  -- A new E-Wash partner is approved only after their documents are approved.
  if new.status = 'active' and old.status = 'pending'
     and lower(coalesce(new.category, '')) like '%wash%'
     and new.verification_status <> 'approved' then
    raise exception 'not_verified: Approve this laundry''s documents first (Verification documents, above).';
  end if;

  if new.verification_status is distinct from old.verification_status
     and new.verification_status in ('approved', 'rejected') then
    new.verification_reviewed_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists vendors_guard_verification_trg on public.vendors;
create trigger vendors_guard_verification_trg
  before update on public.vendors
  for each row execute function public.vendors_guard_verification();

-- Tell the partner when Hemera decides.
create or replace function public.vendors_verification_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.verification_status is not distinct from old.verification_status then return new; end if;
  begin
    if new.verification_status = 'approved' then
      insert into public.vendor_notifications (vendor_id, kind, title, body)
      values (new.id, 'system', 'Documents approved',
        case when lower(coalesce(new.category, '')) like '%wash%'
          then 'Your documents were approved. Your account is activated.'
          else 'Your documents were approved. Your account is activated, and Hemera can now approve your store.' end);
    elsif new.verification_status = 'rejected' then
      insert into public.vendor_notifications (vendor_id, kind, title, body)
      values (new.id, 'system', 'Documents not approved',
        coalesce(nullif(trim(new.verification_note), ''), 'Some documents could not be accepted.')
        || ' Open Profile → Verification documents to send them again.');
    end if;
  exception when others then
    raise warning 'verification notice failed for %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists vendors_verification_notify_trg on public.vendors;
create trigger vendors_verification_notify_trg
  after update of verification_status on public.vendors
  for each row execute function public.vendors_verification_notify();

-- An E-Chop store is approved only after the partner's documents are approved.
create or replace function public.stores_require_verification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' and old.status <> 'suspended'
     and not exists (select 1 from public.vendors v where v.id = new.vendor_id and v.verification_status = 'approved') then
    raise exception 'not_verified: Approve this restaurant''s documents first (Verification documents, above).';
  end if;
  return new;
end;
$$;
drop trigger if exists stores_require_verification_trg on public.stores;
create trigger stores_require_verification_trg
  before update of status on public.stores
  for each row execute function public.stores_require_verification();

-- Partners already working before this update stay as they are (treated as verified):
-- E-Wash partners already approved, and E-Chop partners whose store is already approved.
update public.vendors v set verification_status = 'approved', verification_reviewed_at = coalesce(v.verification_reviewed_at, now())
 where v.verification_status = 'not_submitted' and v.status in ('active', 'suspended')
   and (lower(coalesce(v.category, '')) like '%wash%'
        or exists (select 1 from public.stores s where s.vendor_id = v.id and s.status in ('approved', 'suspended') and s.deleted_at is null));

notify pgrst, 'reload schema';
