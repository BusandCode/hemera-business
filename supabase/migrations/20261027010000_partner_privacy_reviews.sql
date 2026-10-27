-- =============================================================================
-- Hemera: deleted partners, subscription purchases, customer privacy, product review
--
--   1) Deleting a partner in admin no longer erases them. The account is kept, marked
--      deleted and suspended, listed under "Deleted" in admin and can be restored.
--      Hemera Business shows "Account suspended" to that partner.
--   2) Buying an E-Wash plan is a payment, not an order: laundries are not told about it
--      and can't see it in their order lists.
--   3) Customer address / email / phone are kept in a private table (order_contacts)
--      that only the customer (and the admin backend) can read. Partners no longer get them.
--   4) Products added or changed by a partner wait for Hemera's review before customers
--      can see them. Admin approves or rejects; the partner is notified.
--   5) A check of each restaurant's opening hours against Nigeria time (bottom).
--
-- Safe to run more than once.
-- =============================================================================

-------------------------------------------------------------------------------
-- 1) Deleted partners (soft delete)
-------------------------------------------------------------------------------
alter table public.vendors add column if not exists deleted_at timestamptz;

-- Partner logins whose business record was erased by the old Delete button.
create table if not exists public.hemera_removed_partners (
  user_id       uuid primary key,
  email         text,
  business_name text,
  category      text,
  removed_at    timestamptz not null default now(),
  note          text
);
alter table public.hemera_removed_partners enable row level security;   -- no policies: admin backend only
revoke all on public.hemera_removed_partners from anon, authenticated;

insert into public.hemera_removed_partners (user_id, email, business_name, category, note)
select u.id, u.email, u.raw_user_meta_data->>'business_name', u.raw_user_meta_data->>'category',
       'Deleted with the old Delete button (business record erased)'
  from auth.users u
 where lower(coalesce(u.raw_user_meta_data->>'role', '')) in ('vendor', 'partner')
   and u.email_confirmed_at is not null
   and not exists (select 1 from public.vendors v where v.user_id = u.id)
on conflict (user_id) do nothing;

-- Only Hemera can delete or restore. A deleted partner can't change anything.
create or replace function public.vendors_guard_deleted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.hemera_is_privileged() then return new; end if;

  if tg_op = 'INSERT' then
    if exists (select 1 from public.hemera_removed_partners r where r.user_id = new.user_id) then
      raise exception 'account_suspended: This Hemera Business account has been suspended. Contact Hemera support.';
    end if;
    new.deleted_at := null;
    return new;
  end if;

  if old.deleted_at is not null then
    raise exception 'account_suspended: This Hemera Business account has been suspended. Contact Hemera support.';
  end if;
  if new.deleted_at is distinct from old.deleted_at then
    raise exception 'not_allowed: You cannot change this field.';
  end if;
  return new;
end;
$$;

drop trigger if exists vendors_guard_deleted_trg on public.vendors;
create trigger vendors_guard_deleted_trg
  before insert or update on public.vendors
  for each row execute function public.vendors_guard_deleted();

-- What Hemera Business should show the signed-in partner: 'deleted' or 'ok'.
create or replace function public.hemera_my_partner_state()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.uid() is null then 'none'
    when exists (select 1 from public.vendors v where v.user_id = auth.uid() and v.deleted_at is not null) then 'deleted'
    when exists (select 1 from public.hemera_removed_partners r where r.user_id = auth.uid())
         and not exists (select 1 from public.vendors v where v.user_id = auth.uid()) then 'deleted'
    else 'ok'
  end;
$$;
revoke execute on function public.hemera_my_partner_state() from public, anon;
grant execute on function public.hemera_my_partner_state() to authenticated;

-------------------------------------------------------------------------------
-- 2) E-Wash plan purchases are not orders
-------------------------------------------------------------------------------
-- The purchase row stays (it is the receipt: payment check, admin Subscribers page and
-- the customer's plan history read it), but it no longer acts as an order.
create or replace function public.orders_new_order_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref text := coalesce(new.metadata->>'ref', left(new.id::text, 8));
  v     record;
begin
  begin
    -- E-Chop restaurants already get "New order assigned" from notify_new_order_trigger.
    -- Plan purchases (metadata.kind = 'subscription') are payments: no laundry is told.
    if new.order_type = 'ewash' and new.vendor_id is null
       and coalesce(new.metadata->>'kind', '') <> 'subscription' then
      for v in
        select id from public.vendors
         where lower(coalesce(category, '')) like '%wash%' and status = 'active'
           and deleted_at is null
           and coalesce(accepting_orders, true) = true
           and public.hemera_laundry_matches(state, lga, new.metadata)
      loop
        perform public.hemera_notify('new_request:' || new.id || ':' || v.id, 'partner', 'new_request',
          'New laundry request #' || v_ref,
          'A customer near you needs a pickup. The first laundry to accept gets it.',
          null, v.id, null, new.id);
      end loop;
    end if;
  exception when others then
    raise warning 'new order notify failed for %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

-- Laundries only see real pickup requests in their area, never plan purchases.
create or replace function public.hemera_ewash_offer_visible(p_type text, p_vendor uuid, p_user uuid, p_meta jsonb)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_user = auth.uid() then true
    when p_type = 'ewash' and coalesce(p_meta->>'kind', '') = 'subscription' then false
    when p_type is distinct from 'ewash' or p_vendor is not null then true
    else not exists (
      select 1 from public.vendors v
       where v.user_id = auth.uid()
         and lower(coalesce(v.category, '')) like '%wash%'
         and not public.hemera_laundry_matches(v.state, v.lga, p_meta)
    )
  end;
$$;

-- Remove "New laundry request" notices that were sent for plan purchases.
do $$
begin
  delete from public.vendor_notifications n
   using public.orders o
   where coalesce(o.metadata->>'kind', '') = 'subscription'
     and o.order_type = 'ewash'
     and n.title = 'New laundry request #' || coalesce(o.metadata->>'ref', left(o.id::text, 8));
exception when others then
  raise notice 'Could not tidy old plan notices: %', sqlerrm;
end $$;

-------------------------------------------------------------------------------
-- 3) Customer contact details stay private
-------------------------------------------------------------------------------
create table if not exists public.order_contacts (
  order_id   uuid primary key,
  user_id    uuid,
  details    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists order_contacts_user_idx on public.order_contacts (user_id);
alter table public.order_contacts enable row level security;

drop policy if exists "Customers read their own order contacts" on public.order_contacts;
create policy "Customers read their own order contacts"
  on public.order_contacts for select to authenticated
  using (user_id = auth.uid());

revoke all on public.order_contacts from anon, authenticated;
grant select on public.order_contacts to authenticated;

create or replace function public.hemera_private_order_keys()
returns text[] language sql immutable as $$
  select array['address', 'customer_email', 'customer_name', 'customer_phone', 'phone', 'email',
               'pickup_address', 'delivery_address', 'landmark', 'directions',
               'latitude', 'longitude', 'lat', 'lng', 'location', 'contact_name', 'contact_phone'];
$$;

-- Runs last among the "before" triggers (zz_), after the area (state/LGA) has been filled in.
create or replace function public.orders_keep_contact_private()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  k      text;
  v_priv jsonb := '{}'::jsonb;
begin
  if new.metadata is null or jsonb_typeof(new.metadata) <> 'object' then return new; end if;
  foreach k in array public.hemera_private_order_keys() loop
    if new.metadata ? k then
      v_priv := v_priv || jsonb_build_object(k, new.metadata -> k);
    end if;
  end loop;
  if v_priv = '{}'::jsonb then return new; end if;

  new.metadata := new.metadata - public.hemera_private_order_keys();
  insert into public.order_contacts (order_id, user_id, details)
  values (new.id, new.user_id, v_priv)
  on conflict (order_id) do update
    set details = public.order_contacts.details || excluded.details,
        user_id = coalesce(excluded.user_id, public.order_contacts.user_id),
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists zz_orders_keep_contact_private_trg on public.orders;
create trigger zz_orders_keep_contact_private_trg
  before insert or update of metadata on public.orders
  for each row execute function public.orders_keep_contact_private();

create or replace function public.orders_drop_contact()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.order_contacts where order_id = old.id;
  return old;
end;
$$;
drop trigger if exists orders_drop_contact_trg on public.orders;
create trigger orders_drop_contact_trg
  after delete on public.orders
  for each row execute function public.orders_drop_contact();

-- Move the details out of orders that already exist.
do $$
declare keys text[] := public.hemera_private_order_keys();
begin
  insert into public.order_contacts (order_id, user_id, details)
  select o.id, o.user_id,
         (select jsonb_object_agg(k, o.metadata -> k) from unnest(keys) k where o.metadata ? k)
    from public.orders o
   where jsonb_typeof(o.metadata) = 'object' and o.metadata ?| keys
  on conflict (order_id) do update
    set details = public.order_contacts.details || excluded.details, updated_at = now();

  update public.orders
     set metadata = metadata - keys
   where jsonb_typeof(metadata) = 'object' and metadata ?| keys;
exception when others then
  raise notice 'Could not move contact details out of old orders: %', sqlerrm;
end $$;

-------------------------------------------------------------------------------
-- 4) Product review
-------------------------------------------------------------------------------
alter table public.products add column if not exists review_status       text not null default 'approved';
alter table public.products add column if not exists review_note         text;
alter table public.products add column if not exists reviewed_at         timestamptz;
alter table public.products add column if not exists review_submitted_at timestamptz;
-- Products that existed before this update stay approved; new ones start pending.
alter table public.products alter column review_status set default 'pending';

do $$
begin
  alter table public.products add constraint products_review_status_valid
    check (review_status in ('pending', 'approved', 'rejected'));
exception when duplicate_object then null;
end $$;

create or replace function public.products_review_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Admin side
  if public.hemera_is_privileged() then
    if tg_op = 'INSERT' then
      -- Products Hemera adds itself (admin Products page) are live straight away.
      new.review_status := coalesce(nullif(new.review_status, 'pending'), 'approved');
      new.reviewed_at   := now();
    elsif new.review_status is distinct from old.review_status then
      new.reviewed_at := now();
      if new.review_status = 'approved' then new.review_note := null; end if;
    end if;
    return new;
  end if;

  -- Partner: a new product waits for review
  if tg_op = 'INSERT' then
    new.review_status       := 'pending';
    new.review_note         := null;
    new.reviewed_at         := null;
    new.review_submitted_at := now();
    return new;
  end if;

  -- Partner: can't set the review fields
  new.review_status := old.review_status;
  new.review_note   := old.review_note;
  new.reviewed_at   := old.reviewed_at;
  new.review_submitted_at := old.review_submitted_at;

  -- Changing what customers see (name, description, photo, category) sends it back for review.
  -- Price, stock and preparation time can change without a review.
  if new.name is distinct from old.name
     or new.description is distinct from old.description
     or new.image_url is distinct from old.image_url
     or new.category is distinct from old.category then
    new.review_status       := 'pending';
    new.review_note         := null;
    new.review_submitted_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists products_review_guard_trg on public.products;
create trigger products_review_guard_trg
  before insert or update on public.products
  for each row execute function public.products_review_guard();

-- Tell the partner when Hemera approves or rejects a product.
create or replace function public.products_review_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_vendor uuid;
begin
  if new.review_status is not distinct from old.review_status
     or new.review_status not in ('approved', 'rejected') then
    return new;
  end if;
  begin
    select s.vendor_id into v_vendor from public.stores s where s.id = new.store_id;
    if v_vendor is not null then
      insert into public.vendor_notifications (vendor_id, kind, title, body)
      values (v_vendor, 'store',
        case when new.review_status = 'approved' then 'Product approved' else 'Product not approved' end,
        case when new.review_status = 'approved'
          then '"' || new.name || '" is now live. Customers can see and order it.'
          else '"' || new.name || '" was not approved'
               || coalesce(': ' || rtrim(nullif(trim(new.review_note), ''), '.') || '.', '.')
               || ' Edit the product and save it to send it for review again.' end);
    end if;
  exception when others then
    raise warning 'product review notice failed for %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists products_review_notify_trg on public.products;
create trigger products_review_notify_trg
  after update of review_status on public.products
  for each row execute function public.products_review_notify();

-- Customers only see approved products. The partner always sees their own.
drop policy if exists "Customers see sellable products only" on public.products;
create policy "Customers see sellable products only"
  on public.products as restrictive for select to anon, authenticated
  using (
    public.hemera_store_owned(store_id)
    or (in_stock = true and review_status = 'approved' and public.hemera_store_sellable(store_id))
  );

-- Items in the cart that can't be ordered now (sold out, not approved, or the restaurant is closed/paused).
create or replace function public.hemera_echop_unavailable_items(p_product_ids uuid[])
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(x), '{}')
  from unnest(coalesce(p_product_ids, '{}')) as x
  where not exists (
    select 1 from public.products p
    where p.id = x and p.in_stock = true and p.review_status = 'approved'
      and public.hemera_store_orderable(p.store_id)
  );
$$;
grant execute on function public.hemera_echop_unavailable_items(uuid[]) to anon, authenticated;

-------------------------------------------------------------------------------
-- 5) Opening hours: what customers see right now (Nigeria time)
-------------------------------------------------------------------------------
create or replace function public.hemera_my_store_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'now_lagos',        to_char(now() at time zone 'Africa/Lagos', 'Dy HH12:MI AM'),
    'open_by_hours',    public.hemera_schedule_open_at(s.hours_schedule),
    'accepting_orders', coalesce(v.accepting_orders, true),
    'store_status',     s.status,
    'orderable',        public.hemera_store_orderable(s.id))
  from public.stores s join public.vendors v on v.id = s.vendor_id
  where v.user_id = auth.uid() and s.deleted_at is null
  limit 1;
$$;
revoke execute on function public.hemera_my_store_status() from public, anon;
grant execute on function public.hemera_my_store_status() to authenticated;

notify pgrst, 'reload schema';

-- Check (results show below): every live restaurant and whether customers can order now.
select s.name,
       to_char(now() at time zone 'Africa/Lagos', 'Dy HH12:MI AM')                     as nigeria_time_now,
       s.hours_schedule -> (array['sun','mon','tue','wed','thu','fri','sat'])
         [extract(dow from now() at time zone 'Africa/Lagos')::int + 1]                as todays_hours,
       public.hemera_schedule_open_at(s.hours_schedule)                                as open_by_hours,
       coalesce(v.accepting_orders, true)                                              as accepting_orders,
       v.status                                                                        as partner_status,
       public.hemera_store_orderable(s.id)                                             as customers_can_order
  from public.stores s join public.vendors v on v.id = s.vendor_id
 where s.deleted_at is null and s.status = 'approved'
 order by s.name;
