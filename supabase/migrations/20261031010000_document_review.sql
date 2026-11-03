-- =============================================================================
-- Hemera: Verify Business — each document reviewed on its own.
--
-- Documents (Hemera Business → Profile → Verify Business):
--   E-Chop                 : NIN, CAC certificate, utility bill, Tax ID (TIN)
--   E-Wash, shop owner     : NIN, CAC certificate, utility bill, Tax ID (TIN)
--   E-Wash, student        : student ID, NIN, utility bill, passport photograph
--
-- Each document is Pending review / Verified / Rejected (with a reason). A rejected document can be
-- replaced by the partner; the others stay as they are.
-- Overall status (vendors.verification_status), worked out automatically:
--   not_submitted = Not submitted · pending = Pending review · rejected = Action required · approved = Verified
-- A partner request (E-Chop or E-Wash) can be approved only when the partner is Verified, or when
-- the admin chooses "Approve without documents" (vendors.verification_waived).
-- Needs 20261030020000_partner_verification.sql. Safe to run more than once.
-- =============================================================================

-- 1) Per-document status
alter table public.partner_documents add column if not exists status        text not null default 'pending';
alter table public.partner_documents add column if not exists reject_reason text;
alter table public.partner_documents add column if not exists reviewed_at   timestamptz;
alter table public.partner_documents add column if not exists reviewed_by   uuid;
do $$ begin
  alter table public.partner_documents add constraint partner_documents_status_valid
    check (status in ('pending', 'verified', 'rejected'));
exception when duplicate_object then null; end $$;

-- doc types: add passport photograph
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.partner_documents'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) ilike '%doc_type%'
  loop
    execute format('alter table public.partner_documents drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.partner_documents add constraint partner_documents_doc_type_valid
  check (doc_type in ('cac', 'tin', 'nin', 'utility', 'student_id', 'passport'));

alter table public.vendors add column if not exists verification_waived boolean not null default false;

-- 2) Carry over what was already decided
--    Approved partners with no documents (approved before documents existed) = approved without documents.
update public.vendors v set verification_waived = true
 where v.verification_status = 'approved'
   and not exists (select 1 from public.partner_documents d where d.vendor_id = v.id);
update public.partner_documents d set status = 'verified', reviewed_at = coalesce(d.reviewed_at, now())
  from public.vendors v
 where v.id = d.vendor_id and v.verification_status = 'approved' and d.status = 'pending';
update public.partner_documents d
   set status = 'rejected', reject_reason = coalesce(nullif(trim(v.verification_note), ''), 'Please send this document again.'),
       reviewed_at = coalesce(d.reviewed_at, now())
  from public.vendors v
 where v.id = d.vendor_id and v.verification_status = 'rejected' and d.status = 'pending';

-- 3) What each partner must send
create or replace function public.hemera_required_documents(p_category text, p_student boolean)
returns text[] language sql immutable as $$
  select case
    when lower(coalesce(p_category, '')) like '%wash%' and coalesce(p_student, false)
      then array['student_id', 'nin', 'utility', 'passport']
    else array['nin', 'cac', 'utility', 'tin']
  end;
$$;

create or replace function public.hemera_document_label(p_type text)
returns text language sql immutable as $$
  select case p_type
    when 'cac' then 'CAC certificate' when 'tin' then 'Tax ID (TIN)' when 'nin' then 'NIN'
    when 'utility' then 'Utility bill' when 'student_id' then 'Student ID' when 'passport' then 'Passport photograph'
    else p_type end;
$$;

-- 4) Work out the overall status from the documents
create or replace function public.hemera_refresh_verification(p_vendor uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v        public.vendors%rowtype;
  needed   text[];
  t        text;
  d        public.partner_documents%rowtype;
  n_docs   int;
  missing  text[] := '{}';
  rejected text[] := '{}';
  all_ok   boolean := true;
  st       text;
  note     text;
begin
  select * into v from public.vendors where id = p_vendor;
  if not found then return null; end if;
  if v.verification_waived then
    st := 'approved'; note := null;
  else
    needed := public.hemera_required_documents(v.category, v.is_student);
    select count(*) into n_docs from public.partner_documents where vendor_id = v.id;
    foreach t in array needed loop
      select * into d from public.partner_documents where vendor_id = v.id and doc_type = t;
      if not found then
        missing := missing || public.hemera_document_label(t); all_ok := false;
      elsif d.status = 'rejected' then
        rejected := rejected || (public.hemera_document_label(t) || ': ' || coalesce(nullif(trim(d.reject_reason), ''), 'not accepted'));
        all_ok := false;
      elsif d.status <> 'verified' then
        all_ok := false;
      end if;
    end loop;

    if n_docs = 0 and v.verification_submitted_at is null then
      st := 'not_submitted';
    elsif all_ok then
      st := 'approved';
    elsif array_length(rejected, 1) > 0 or (array_length(missing, 1) > 0 and v.verification_submitted_at is not null) then
      st := 'rejected';
      note := array_to_string(rejected || (case when array_length(missing, 1) > 0
                then array['Still needed: ' || array_to_string(missing, ', ')] else '{}'::text[] end), '. ');
    else
      st := 'pending';
    end if;
  end if;

  if st is distinct from v.verification_status or note is distinct from v.verification_note then
    update public.vendors set verification_status = st, verification_note = note where id = v.id;
  end if;
  return st;
end;
$$;
revoke execute on function public.hemera_refresh_verification(uuid) from public, anon, authenticated;

create or replace function public.partner_documents_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    new.reviewed_at := case when new.status = 'pending' then null else now() end;
    if new.status <> 'rejected' then new.reject_reason := null; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists partner_documents_changed_trg on public.partner_documents;
create trigger partner_documents_changed_trg
  before update on public.partner_documents
  for each row execute function public.partner_documents_changed();

create or replace function public.partner_documents_after()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.hemera_refresh_verification(coalesce(new.vendor_id, old.vendor_id));
  -- Tell the partner straight away when one document is rejected.
  if tg_op = 'UPDATE' and new.status = 'rejected' and old.status is distinct from 'rejected' then
    begin
      insert into public.vendor_notifications (vendor_id, kind, title, body)
      values (new.vendor_id, 'system', 'Document not approved: ' || public.hemera_document_label(new.doc_type),
              regexp_replace(coalesce(nullif(trim(new.reject_reason), ''), 'This document could not be accepted'), '([^.!?])$', '\1.')
              || ' Open Profile → Verify Business to upload a new one.');
    exception when others then raise warning 'document notice failed: %', sqlerrm;
    end;
  end if;
  return null;
end;
$$;
drop trigger if exists partner_documents_after_trg on public.partner_documents;
create trigger partner_documents_after_trg
  after insert or update or delete on public.partner_documents
  for each row execute function public.partner_documents_after();

-- 5) Partner: send documents (first time, or replacements for rejected / missing ones)
-- p_docs = [{ "type": "cac", "path": "<vendor id>/cac-123.jpg", "number": null }, ...]
create or replace function public.hemera_submit_verification(p_docs jsonb, p_is_student boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v       public.vendors%rowtype;
  d       jsonb;
  t       text;
  cur     public.partner_documents%rowtype;
  needed  text[];
  student boolean;
begin
  select * into v from public.vendors where user_id = auth.uid() and deleted_at is null;
  if not found then raise exception 'not_found: Partner account not found.'; end if;
  if v.verification_status = 'approved' then raise exception 'approved: Your business is already verified.'; end if;

  -- Shop owner / student can only change before any document was verified.
  student := case when lower(coalesce(v.category, '')) like '%wash%' then coalesce(p_is_student, false) else false end;
  if student is distinct from v.is_student
     and exists (select 1 from public.partner_documents where vendor_id = v.id and status = 'verified') then
    student := v.is_student;
  end if;
  needed := public.hemera_required_documents(v.category, student);

  for d in select * from jsonb_array_elements(coalesce(p_docs, '[]'::jsonb)) loop
    t := d->>'type';
    if t is null or not (t = any (needed)) then continue; end if;
    if coalesce(d->>'path', '') not like v.id::text || '/%' then
      raise exception 'bad_file: A document was not uploaded correctly. Please try again.';
    end if;
    if t in ('tin', 'nin') and length(regexp_replace(coalesce(d->>'number', ''), '\D', '', 'g')) < 8 then
      raise exception 'number: Enter the % number.', case t when 'tin' then 'Tax ID (TIN)' else 'NIN' end;
    end if;
    select * into cur from public.partner_documents where vendor_id = v.id and doc_type = t;
    if found and cur.status = 'verified' then continue; end if;   -- verified documents stay
    insert into public.partner_documents (vendor_id, doc_type, file_path, doc_number, status)
    values (v.id, t, d->>'path', nullif(trim(coalesce(d->>'number', '')), ''), 'pending')
    on conflict (vendor_id, doc_type) do update
      set file_path = excluded.file_path, doc_number = excluded.doc_number, status = 'pending',
          reject_reason = null, reviewed_at = null, reviewed_by = null, created_at = now();
  end loop;

  foreach t in array needed loop
    if not exists (select 1 from public.partner_documents where vendor_id = v.id and doc_type = t and status <> 'rejected') then
      raise exception 'missing: Please add your %.', public.hemera_document_label(t);
    end if;
  end loop;

  update public.vendors
     set is_student = student, verification_submitted_at = now()
   where id = v.id;
  perform public.hemera_refresh_verification(v.id);
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.hemera_submit_verification(jsonb, boolean) from public, anon;
grant execute on function public.hemera_submit_verification(jsonb, boolean) to authenticated;

-- 6) Partner: what to show (status of each document, never the files)
create or replace function public.hemera_my_verification()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'status', v.verification_status, 'note', v.verification_note, 'is_student', v.is_student,
    'waived', v.verification_waived, 'category', v.category,
    'submitted_at', v.verification_submitted_at, 'reviewed_at', v.verification_reviewed_at,
    'required', to_jsonb(public.hemera_required_documents(v.category, v.is_student)),
    'documents', coalesce((
      select jsonb_agg(jsonb_build_object('type', d.doc_type, 'status', d.status, 'reason', d.reject_reason,
                                          'uploaded_at', d.created_at, 'reviewed_at', d.reviewed_at) order by d.doc_type)
      from public.partner_documents d where d.vendor_id = v.id), '[]'::jsonb))
  from public.vendors v where v.user_id = auth.uid() and v.deleted_at is null limit 1;
$$;
revoke execute on function public.hemera_my_verification() from public, anon;
grant execute on function public.hemera_my_verification() to authenticated;

-- 7) Rules on the partner account
create or replace function public.vendors_guard_verification()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('authenticated', 'anon') and (
       new.verification_status is distinct from old.verification_status
    or new.verification_note is distinct from old.verification_note
    or new.verification_reviewed_at is distinct from old.verification_reviewed_at
    or new.verification_waived is distinct from old.verification_waived
    or new.is_student is distinct from old.is_student) then
    raise exception 'not_allowed: Verification is handled by Hemera.';
  end if;

  -- A partner request (E-Chop or E-Wash) is approved only once the business is verified,
  -- or when the admin approves without documents. Reactivating a suspended partner is not affected.
  if new.status = 'active' and old.status in ('pending', 'rejected')
     and new.verification_status <> 'approved' then
    raise exception 'not_verified: This partner''s documents are not all verified yet. Verify them, or choose Approve without documents.';
  end if;

  if new.verification_status is distinct from old.verification_status
     and new.verification_status in ('approved', 'rejected') then
    new.verification_reviewed_at := now();
  end if;
  return new;
end;
$$;

-- Partner notice: only "verified" here (rejections are sent per document, above).
create or replace function public.vendors_verification_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.verification_status is not distinct from old.verification_status then return new; end if;
  if new.verification_status = 'approved' and not new.verification_waived then
    begin
      insert into public.vendor_notifications (vendor_id, kind, title, body)
      values (new.id, 'system', 'Business verified',
        case when new.status = 'active' then 'All your documents were verified.'
             else 'All your documents were verified. Hemera will now approve your account.' end);
    exception when others then
      raise warning 'verification notice failed for %: %', new.id, sqlerrm;
    end;
  end if;
  return new;
end;
$$;

-- 8) Bring every partner's overall status up to date
do $$
declare r record;
begin
  for r in select id from public.vendors loop
    perform public.hemera_refresh_verification(r.id);
  end loop;
end $$;

notify pgrst, 'reload schema';
