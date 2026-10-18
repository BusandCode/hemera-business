-- Store approval flow for E-Chop partners. Safe to run more than once.
--
-- Store statuses: pending → approved | rejected (admin), suspended (admin), deleted (owner, soft delete).
-- Rules enforced here (not just in the app):
--   * one active (not deleted) store per partner, also under concurrent requests
--   * partners can't approve/reject their own store; editing a rejected store resubmits it
--   * deleting a store is a soft delete (orders/finance history is kept)
--   * products can only be created/edited while the store is approved
--   * customers only see approved stores and in-stock products of approved stores
--   * new E-Chop orders can only go to an approved store
--   * every status change is logged in store_status_log; owner is notified on approve/reject

------------------------------------------------------------------------------
-- 0) Who is allowed to do admin things: SQL editor, service role, admin emails
------------------------------------------------------------------------------
create or replace function public.hemera_is_privileged()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r text := auth.role();
begin
  if r is null then return true; end if;              -- SQL editor / direct DB connection (no JWT)
  if r = 'service_role' then return true; end if;      -- server key (admin backend, edge functions)
  if auth.uid() is null then return false; end if;     -- anon
  return coalesce(public.is_admin_email((select email from auth.users where id = auth.uid())), false);
end;
$$;

------------------------------------------------------------------------------
-- 1) Columns
------------------------------------------------------------------------------
alter table public.stores add column if not exists hours_schedule   jsonb;
alter table public.stores add column if not exists rejection_reason text;
alter table public.stores add column if not exists submitted_at     timestamptz;
alter table public.stores add column if not exists reviewed_at      timestamptz;
alter table public.stores add column if not exists deleted_at       timestamptz;

------------------------------------------------------------------------------
-- 2) Statuses: drop old status checks, map old values, add the new check
------------------------------------------------------------------------------
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.stores'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.stores drop constraint %I', c.conname);
  end loop;
end $$;

-- Old flow: draft/pending/published/suspended → new flow
update public.stores set status = 'approved' where status = 'published';
update public.stores set status = 'pending'  where status = 'draft';
update public.stores set status = 'pending'  where status is null;

alter table public.stores
  add constraint stores_status_check
  check (status in ('pending', 'approved', 'rejected', 'suspended', 'deleted'));
alter table public.stores alter column status set default 'pending';

-- Description: max 60 characters (existing longer ones are left alone until edited)
alter table public.stores drop constraint if exists stores_description_len;
alter table public.stores
  add constraint stores_description_len
  check (description is null or char_length(description) <= 60) not valid;

------------------------------------------------------------------------------
-- 3) One active store per partner (a deleted store frees the slot)
------------------------------------------------------------------------------
-- Remove any plain unique rule on vendor_id; it would block "create again after delete".
do $$
declare r record; vcol smallint;
begin
  select attnum into vcol from pg_attribute
  where attrelid = 'public.stores'::regclass and attname = 'vendor_id';

  for r in
    select conname from pg_constraint
    where conrelid = 'public.stores'::regclass and contype = 'u' and conkey = array[vcol]
  loop
    execute format('alter table public.stores drop constraint %I', r.conname);
  end loop;

  for r in
    select i.relname from pg_index x
    join pg_class i on i.oid = x.indexrelid
    where x.indrelid = 'public.stores'::regclass
      and x.indisunique and not x.indisprimary and x.indpred is null
      and x.indkey::text = vcol::text
  loop
    execute format('drop index if exists public.%I', r.relname);
  end loop;
end $$;

-- If a partner somehow has two live stores, keep one and soft-delete the rest.
update public.stores s
set deleted_at = now(), status = 'deleted'
where s.deleted_at is null
  and exists (
    select 1 from public.stores n
    where n.vendor_id = s.vendor_id and n.deleted_at is null and n.id::text > s.id::text
  );

create unique index if not exists stores_one_active_per_vendor
  on public.stores (vendor_id) where deleted_at is null;

------------------------------------------------------------------------------
-- 4) Audit log of store status changes
------------------------------------------------------------------------------
create table if not exists public.store_status_log (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null,
  vendor_id   uuid,
  from_status text,
  to_status   text not null,
  reason      text,
  changed_by  uuid,           -- auth user id, null when changed from SQL editor / server
  changed_at  timestamptz not null default now()
);
alter table public.store_status_log enable row level security;
drop policy if exists "Partners read own store log" on public.store_status_log;
create policy "Partners read own store log" on public.store_status_log
  for select to authenticated
  using (vendor_id in (select v.id from public.vendors v where v.user_id = auth.uid()));

------------------------------------------------------------------------------
-- 5) Guard: what partners may do to their store
------------------------------------------------------------------------------
create or replace function public.stores_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if public.hemera_is_privileged() then return old; end if;
    raise exception 'not_allowed: Use Delete store in the app. Stores are archived, not erased.';
  end if;

  -- Admin side
  if public.hemera_is_privileged() then
    if tg_op = 'INSERT' then
      new.submitted_at := coalesce(new.submitted_at, now());
    elsif new.status is distinct from old.status then
      if new.status in ('approved', 'rejected', 'suspended') then new.reviewed_at := now(); end if;
      if new.status = 'approved' then new.rejection_reason := null; end if;
      if new.status = 'deleted' and new.deleted_at is null then new.deleted_at := now(); end if;
    end if;
    return new;
  end if;

  -- Partner: create
  if tg_op = 'INSERT' then
    if not exists (
      select 1 from public.vendors v
      where v.id = new.vendor_id and v.user_id = auth.uid()
        and v.status = 'active' and v.category = 'echop'
    ) then
      raise exception 'not_allowed: Only approved E-Chop partners can create a store.';
    end if;
    new.status           := 'pending';
    new.rejection_reason := null;
    new.reviewed_at      := null;
    new.deleted_at       := null;
    new.submitted_at     := now();
    return new;
  end if;

  -- Partner: update
  if old.deleted_at is not null then
    raise exception 'not_allowed: This store has been deleted.';
  end if;
  if new.vendor_id is distinct from old.vendor_id
     or new.reviewed_at is distinct from old.reviewed_at
     or new.submitted_at is distinct from old.submitted_at then
    raise exception 'not_allowed: You cannot change this field.';
  end if;

  -- Soft delete
  if new.deleted_at is not null then
    new.status := 'deleted';
    return new;
  end if;

  if old.status = 'suspended' then
    raise exception 'store_suspended: Your store is suspended. Contact Hemera support.';
  end if;
  if new.status is distinct from old.status then
    raise exception 'not_allowed: Only Hemera can approve or reject a store.';
  end if;
  if new.rejection_reason is distinct from old.rejection_reason then
    new.rejection_reason := old.rejection_reason;
  end if;

  -- Editing a rejected store sends it back for review
  if old.status = 'rejected' then
    new.status           := 'pending';
    new.rejection_reason := null;
    new.submitted_at     := now();
  end if;

  return new;
end;
$$;

drop trigger if exists stores_guard_trg on public.stores;
create trigger stores_guard_trg
  before insert or update or delete on public.stores
  for each row execute function public.stores_guard();

------------------------------------------------------------------------------
-- 6) After a status change: audit + notify the owner
------------------------------------------------------------------------------
create or replace function public.stores_after_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.store_status_log (store_id, vendor_id, from_status, to_status, reason, changed_by)
    values (
      new.id, new.vendor_id,
      case when tg_op = 'UPDATE' then old.status end,
      new.status,
      case when new.status = 'rejected' then new.rejection_reason end,
      auth.uid()
    );
  end if;

  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status = 'approved' then
      insert into public.vendor_notifications (vendor_id, kind, title, body)
      values (new.vendor_id, 'store', 'Your store is approved 🎉',
        'Customers can now find ' || new.name || '. Add your products and keep them in stock to start receiving orders.');
    elsif new.status = 'rejected' then
      insert into public.vendor_notifications (vendor_id, kind, title, body)
      values (new.vendor_id, 'store', 'Store not approved',
        coalesce('Reason: ' || nullif(new.rejection_reason, ''), 'Your store needs changes.')
        || ' Edit your store and resubmit it for review.');
    elsif new.status = 'suspended' then
      insert into public.vendor_notifications (vendor_id, kind, title, body)
      values (new.vendor_id, 'store', 'Store suspended',
        'Your store is hidden from customers. Contact Hemera support for help.');
    end if;
  end if;

  return null;
end;
$$;

drop trigger if exists stores_after_status_trg on public.stores;
create trigger stores_after_status_trg
  after insert or update on public.stores
  for each row execute function public.stores_after_status();

------------------------------------------------------------------------------
-- 7) Products: only an approved store can add or edit products
------------------------------------------------------------------------------
create or replace function public.products_require_approved_store()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  s_status text; s_deleted timestamptz; s_owner uuid;
begin
  if public.hemera_is_privileged() then return new; end if;

  select s.status, s.deleted_at, v.user_id
    into s_status, s_deleted, s_owner
  from public.stores s
  join public.vendors v on v.id = s.vendor_id
  where s.id = new.store_id;

  if s_owner is null or s_owner <> auth.uid() then
    raise exception 'not_allowed: This product does not belong to your store.';
  end if;
  if s_deleted is not null or s_status <> 'approved' then
    raise exception 'store_not_approved: Your store must be approved before you can add or edit products.';
  end if;
  return new;
end;
$$;

drop trigger if exists products_require_approved_store_trg on public.products;
create trigger products_require_approved_store_trg
  before insert or update on public.products
  for each row execute function public.products_require_approved_store();

------------------------------------------------------------------------------
-- 8) What customers can see (RESTRICTIVE: on top of existing read policies)
------------------------------------------------------------------------------
-- Helpers run with owner rights, because customers can't read the vendors table.
create or replace function public.hemera_store_owned(p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.stores s join public.vendors v on v.id = s.vendor_id
    where s.id = p_store_id and v.user_id = auth.uid()
  );
$$;

create or replace function public.hemera_vendor_mine(p_vendor_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.vendors v where v.id = p_vendor_id and v.user_id = auth.uid());
$$;

create or replace function public.hemera_vendor_active(p_vendor_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.vendors v where v.id = p_vendor_id and v.status = 'active');
$$;

create or replace function public.hemera_store_sellable(p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.stores s join public.vendors v on v.id = s.vendor_id
    where s.id = p_store_id and s.status = 'approved' and s.deleted_at is null and v.status = 'active'
  );
$$;

drop policy if exists "Hide out-of-stock products from customers" on public.products;
drop policy if exists "Customers see sellable products only" on public.products;
create policy "Customers see sellable products only"
  on public.products as restrictive for select to anon, authenticated
  using (
    public.hemera_store_owned(store_id)
    or (in_stock = true and public.hemera_store_sellable(store_id))
  );

drop policy if exists "Customers see approved stores only" on public.stores;
create policy "Customers see approved stores only"
  on public.stores as restrictive for select to anon, authenticated
  -- Uses the row's own columns (not a lookup by id) so it also works on the row being inserted.
  using (
    public.hemera_vendor_mine(vendor_id)
    or (status = 'approved' and deleted_at is null and public.hemera_vendor_active(vendor_id))
  );

------------------------------------------------------------------------------
-- 9) Orders: new E-Chop orders only to an approved store
------------------------------------------------------------------------------
create or replace function public.orders_require_approved_store()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.hemera_is_privileged() then return new; end if;
  if new.order_type = 'echop' and new.vendor_id is not null
     and (tg_op = 'INSERT' or new.vendor_id is distinct from old.vendor_id) then
    if not exists (
      select 1 from public.stores s
      join public.vendors v on v.id = s.vendor_id
      where s.vendor_id = new.vendor_id and s.status = 'approved'
        and s.deleted_at is null and v.status = 'active'
    ) then
      raise exception 'store_unavailable: This store is not taking orders right now.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_require_approved_store_trg on public.orders;
create trigger orders_require_approved_store_trg
  before insert or update of vendor_id on public.orders
  for each row execute function public.orders_require_approved_store();

------------------------------------------------------------------------------
-- 10) Live updates: the partner app listens for its store's status changes
------------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'stores'
  ) then
    alter publication supabase_realtime add table public.stores;
  end if;
exception when undefined_object then
  raise notice 'supabase_realtime publication not found; skipping live updates.';
end $$;

------------------------------------------------------------------------------
-- 11) Checks
------------------------------------------------------------------------------
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.products'::regclass) then
    raise warning 'Row level security is OFF on public.products: customers can still see every product.';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.stores'::regclass) then
    raise warning 'Row level security is OFF on public.stores: customers can still see every store.';
  end if;
end $$;
