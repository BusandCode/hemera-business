-- =============================================================================
-- Multi-restaurant checkout (E-Chop) and orders made by the database after payment.
--
-- Replaces 20261019010000_orders_after_payment.sql (everything from it is
-- included here, so it doesn't matter whether that one was run). Safe to run
-- more than once.
--
-- How it works
-- 1) The customer's cart can hold food from many restaurants. When the bank
--    account for the transfer is shown, the app saves the whole cart in
--    pending_orders (one row per payment).
-- 2) When the payment is marked paid in wallet_transactions, a trigger:
--      - records the payment once in `checkouts` (the central payment record:
--        total paid, food, delivery, service fee, discount, commission, what
--        restaurants are owed);
--      - creates ONE ORDER PER RESTAURANT, each with only that restaurant's
--        items, the customer's delivery details and its own status.
--    The app calls hemera_complete_paid_order() too, in case the trigger
--    couldn't (it never creates an order twice).
-- 3) Money per restaurant order:
--      orders.total_kobo  = the restaurant's food (server prices x quantity)
--      orders.payout_kobo = what the restaurant is owed = food - commission
--      metadata.total     = the customer's share of the payment for this
--                           restaurant (food + its delivery fee + its share of
--                           service fee/discount). These add up to the payment.
--    Delivery fee is charged once per restaurant, service fee once per checkout,
--    commission % comes from the admin Pricing page (echop_commission_percent).
-- 4) Closed or paused restaurants are hidden from customers:
--    hemera_orderable_store_ids() lists the stores customers can order from
--    right now; hemera_echop_unavailable_items() is checked before payment.
-- =============================================================================

-------------------------------------------------------------------------------
-- 0) Helpers
-------------------------------------------------------------------------------
create or replace function public.hemera_is_paid_status(p_status text)
returns boolean language sql immutable as $$
  select lower(coalesce(p_status, '')) in ('success', 'successful', 'completed', 'paid');
$$;

create or replace function public.hemera_hhmm(p text)
returns int language sql immutable as $$
  select case when p ~ '^\d{1,2}:\d{2}' then split_part(p, ':', 1)::int * 60 + left(split_part(p, ':', 2), 2)::int end;
$$;

-- Same rules as the customer app: no schedule = open; "to" earlier than "from" runs past midnight.
create or replace function public.hemera_schedule_open_at(p_schedule jsonb, p_at timestamptz default now())
returns boolean
language plpgsql
stable
as $$
declare
  t      timestamp := p_at at time zone 'Africa/Lagos';
  mins   int := extract(hour from t)::int * 60 + extract(minute from t)::int;
  dow    int := extract(dow from t)::int;
  keys   text[] := array['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  today  jsonb;
  yest   jsonb;
  f int; e int;
begin
  if p_schedule is null or jsonb_typeof(p_schedule) <> 'object' or p_schedule = '{}'::jsonb then
    return true;
  end if;
  today := p_schedule -> keys[dow + 1];
  yest  := p_schedule -> keys[((dow + 6) % 7) + 1];

  if coalesce((today->>'open')::boolean, false) then
    f := public.hemera_hhmm(today->>'from'); e := public.hemera_hhmm(today->>'to');
    if f is not null and e is not null and f <> e then
      if e > f and mins >= f and mins < e then return true; end if;
      if e < f and mins >= f then return true; end if;
    end if;
  end if;

  if coalesce((yest->>'open')::boolean, false) then
    f := public.hemera_hhmm(yest->>'from'); e := public.hemera_hhmm(yest->>'to');
    if f is not null and e is not null and e < f and mins < e then return true; end if;
  end if;

  return false;
end;
$$;

-- A number from the admin Pricing settings (pricing_settings key/value), or the default.
create or replace function public.hemera_pricing(p_key text, p_default numeric)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare v numeric;
begin
  begin
    execute 'select (value)::text::numeric from public.pricing_settings where key = $1 limit 1' into v using p_key;
  exception when others then
    v := null;
  end;
  return coalesce(v, p_default);
end;
$$;

-- Commission setting (0% to start). Shown on the admin Pricing page.
do $$
begin
  insert into public.pricing_settings (key, value) values ('echop_commission_percent', '0');
exception when unique_violation then null;
         when others then raise notice 'Could not add echop_commission_percent to pricing_settings: %', sqlerrm;
end $$;

-------------------------------------------------------------------------------
-- 1) Which restaurants customers can order from right now
-------------------------------------------------------------------------------
create or replace function public.hemera_store_orderable(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.stores s join public.vendors v on v.id = s.vendor_id
    where s.id = p_store_id
      and s.status = 'approved' and s.deleted_at is null
      and v.status = 'active'
      and coalesce(v.accepting_orders, true) = true
      and public.hemera_schedule_open_at(s.hours_schedule)
  );
$$;

create or replace function public.hemera_orderable_store_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select s.id from public.stores s join public.vendors v on v.id = s.vendor_id
  where s.status = 'approved' and s.deleted_at is null
    and v.status = 'active'
    and coalesce(v.accepting_orders, true) = true
    and public.hemera_schedule_open_at(s.hours_schedule);
$$;

-- Items in the cart that can't be ordered now (sold out, or the restaurant is closed/paused).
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
    where p.id = x and p.in_stock = true and public.hemera_store_orderable(p.store_id)
  );
$$;

grant execute on function public.hemera_schedule_open_at(jsonb, timestamptz) to anon, authenticated;
grant execute on function public.hemera_orderable_store_ids() to anon, authenticated;
grant execute on function public.hemera_echop_unavailable_items(uuid[]) to anon, authenticated;
revoke execute on function public.hemera_pricing(text, numeric) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 2) Tables: pending_orders, checkouts, new order columns
-------------------------------------------------------------------------------
create table if not exists public.pending_orders (
  tx_ref       text primary key,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  order_type   text not null check (order_type in ('echop', 'ewash')),
  amount_kobo  bigint not null check (amount_kobo > 0),
  metadata     jsonb not null default '{}'::jsonb,
  status       text not null default 'waiting' check (status in ('waiting', 'created', 'failed')),
  order_id     text,
  error        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists pending_orders_user_idx on public.pending_orders (user_id, created_at desc);
alter table public.pending_orders enable row level security;

drop policy if exists "Customers save their own pending order" on public.pending_orders;
create policy "Customers save their own pending order"
  on public.pending_orders for insert to authenticated
  with check (user_id = auth.uid() and status = 'waiting' and order_id is null and error is null);

drop policy if exists "Customers read their own pending orders" on public.pending_orders;
create policy "Customers read their own pending orders"
  on public.pending_orders for select to authenticated
  using (user_id = auth.uid());

grant select, insert on public.pending_orders to authenticated;

-- The central record of each E-Chop payment and how it is split.
create table if not exists public.checkouts (
  id                  uuid primary key default gen_random_uuid(),
  ref                 text not null,
  tx_ref              text not null unique,
  user_id             uuid not null references auth.users (id) on delete cascade,
  status              text not null default 'paid',
  paid_kobo           bigint not null,        -- what the customer paid (the transfer)
  items_kobo          bigint not null default 0,  -- food, all restaurants
  delivery_kobo       bigint not null default 0,  -- delivery fee x restaurants
  service_kobo        bigint not null default 0,
  discount_kobo       bigint not null default 0,  -- promo + referral
  adjust_kobo         bigint not null default 0,  -- paid minus expected (normally 0)
  commission_kobo     bigint not null default 0,
  restaurants_kobo    bigint not null default 0,  -- owed to restaurants in total
  platform_kobo       bigint not null default 0,  -- what Hemera keeps (paid - restaurants)
  restaurant_count    int not null default 0,
  commission_percent  numeric not null default 0,
  created_at          timestamptz not null default now()
);
create index if not exists checkouts_user_idx on public.checkouts (user_id, created_at desc);
alter table public.checkouts enable row level security;

drop policy if exists "Customers read their own checkouts" on public.checkouts;
create policy "Customers read their own checkouts"
  on public.checkouts for select to authenticated
  using (user_id = auth.uid());
grant select on public.checkouts to authenticated;

alter table public.orders add column if not exists checkout_id uuid references public.checkouts (id) on delete set null;
alter table public.orders add column if not exists payout_kobo bigint;
create index if not exists orders_checkout_idx on public.orders (checkout_id);

-------------------------------------------------------------------------------
-- 3) One order per restaurant per payment (replaces "one order per payment")
-------------------------------------------------------------------------------
drop index if exists public.orders_one_per_payment;
do $$
begin
  if exists (
    select 1 from public.orders
    where metadata->>'tx_ref' is not null and order_type in ('echop', 'ewash')
    group by metadata->>'tx_ref', coalesce(metadata->>'store_id', '') having count(*) > 1
  ) then
    raise notice 'Some old orders share a payment reference, so the duplicate guard was not added. The database still checks before creating an order.';
  else
    create unique index if not exists orders_one_per_payment_store
      on public.orders ((metadata->>'tx_ref'), (coalesce(metadata->>'store_id', '')))
      where metadata->>'tx_ref' is not null and order_type in ('echop', 'ewash');
  end if;
end $$;

-------------------------------------------------------------------------------
-- 4) Turn a paid pending order into orders (internal; never called by apps directly)
-------------------------------------------------------------------------------
create or replace function public.hemera_finalize_pending(p_tx_ref text, p_paid_kobo bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p              public.pending_orders;
  v_paid         bigint;
  v_meta         jsonb;
  v_base         jsonb;
  v_ref          text;
  v_order_id     text;
  v_first_id     text;
  v_checkout_id  uuid;
  v_delivery     bigint;
  v_service      bigint;
  v_pct          numeric;
  v_n            int;
  v_items        bigint;
  v_discount     bigint;
  v_expected     bigint;
  v_adjust       bigint;
  v_platform     bigint;   -- service - discount + adjust, shared out by food value
  v_given        bigint := 0;
  v_share        bigint;
  v_comm_total   bigint := 0;
  v_owed_total   bigint := 0;
  v_i            int := 0;
  g              record;
begin
  select * into p from public.pending_orders where tx_ref = p_tx_ref for update;
  if not found then raise exception 'no saved order for this payment'; end if;
  if p.status = 'created' then
    return jsonb_build_object('ok', true, 'ref', p.metadata->>'ref', 'already', true);
  end if;

  v_paid := coalesce(p_paid_kobo, p.amount_kobo);
  v_meta := p.metadata;

  ---------------------------------------------------------------- E-Wash: one order
  if p.order_type = 'ewash' then
    select o.id::text into v_order_id from public.orders o where o.metadata->>'tx_ref' = p.tx_ref limit 1;
    if v_order_id is null then
      insert into public.orders (user_id, order_type, status, total_kobo, metadata)
      values (p.user_id, 'ewash', 'scheduled', p.amount_kobo,
              v_meta || jsonb_build_object('tx_ref', p.tx_ref, 'payment_method', 'transfer'))
      returning id::text into v_order_id;
    end if;
    update public.pending_orders set status = 'created', order_id = v_order_id, error = null, updated_at = now()
     where tx_ref = p.tx_ref;
    return jsonb_build_object('ok', true, 'ref', v_meta->>'ref', 'orders', 1);
  end if;

  ---------------------------------------------------------------- E-Chop: split by restaurant
  -- Cart lines with server prices. Unknown items (deleted products) keep the app's price
  -- and go into an order without a restaurant, for the team to sort out.
  create temporary table if not exists _hemera_lines (
    store_id uuid, vendor_id uuid, store_name text, line jsonb, amount_kobo bigint, qty int
  ) on commit drop;
  delete from pg_temp._hemera_lines;

  insert into pg_temp._hemera_lines (store_id, vendor_id, store_name, line, amount_kobo, qty)
  select pr.store_id, st.vendor_id, st.name,
         jsonb_build_object(
           'id', l->>'id',
           'name', coalesce(pr.name, l->>'name', 'Item'),
           'qty', greatest(coalesce((l->>'qty')::int, 1), 1),
           'price', coalesce(pr.price_kobo / 100.0, (l->>'price')::numeric, 0)
         ),
         greatest(coalesce((l->>'qty')::int, 1), 1)
           * coalesce(pr.price_kobo, round(coalesce((l->>'price')::numeric, 0) * 100))::bigint,
         greatest(coalesce((l->>'qty')::int, 1), 1)
  from jsonb_array_elements(coalesce(v_meta->'lines', '[]'::jsonb)) l
  left join public.products pr
    on (l->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   and pr.id = (l->>'id')::uuid
  left join public.stores st on st.id = pr.store_id;

  select count(distinct coalesce(store_id::text, '-')), coalesce(sum(amount_kobo), 0)
    into v_n, v_items from pg_temp._hemera_lines;
  if v_n = 0 then raise exception 'the order has no items'; end if;

  v_delivery := round(public.hemera_pricing('echop_delivery_fee', 500) * 100);
  v_service  := round(public.hemera_pricing('echop_service_fee', 200) * 100);
  v_pct      := greatest(least(public.hemera_pricing('echop_commission_percent', 0), 100), 0);
  v_discount := least(greatest(round(coalesce((v_meta->>'discount')::numeric, 0) * 100), 0), v_items)::bigint;
  v_expected := v_items + v_delivery * v_n + v_service - v_discount;
  v_adjust   := v_paid - v_expected;

  -- Paid noticeably less than the cart is worth: don't create orders, the team checks it.
  if v_adjust < -100 then
    raise exception 'amount_short: paid % kobo, cart is % kobo', v_paid, v_expected;
  end if;
  v_platform := v_service - v_discount + v_adjust;

  v_ref := coalesce(nullif(v_meta->>'ref', ''), 'CHP-' || (100000 + floor(random() * 900000))::int);

  insert into public.checkouts (ref, tx_ref, user_id, paid_kobo, items_kobo, delivery_kobo, service_kobo,
                                discount_kobo, adjust_kobo, restaurant_count, commission_percent)
  values (v_ref, p.tx_ref, p.user_id, v_paid, v_items, v_delivery * v_n, v_service,
          v_discount, v_adjust, v_n, v_pct)
  on conflict (tx_ref) do update set paid_kobo = excluded.paid_kobo
  returning id into v_checkout_id;

  -- Lets the payment check (orders_verify_transfer_payment) accept these restaurant orders:
  -- each holds only its restaurant's share of the payment. Only this function sets it.
  perform set_config('hemera.finalizing', p.tx_ref, true);

  -- What every restaurant order shares (delivery details, slot, notes...), without cart-wide fields.
  v_base := (v_meta - 'lines' - 'title' - 'total' - 'subtotal' - 'discount' - 'items'
                    - 'referral_discount' - 'store_id' - 'store_name' - 'ref')
            || jsonb_build_object('tx_ref', p.tx_ref, 'payment_method', 'transfer',
                                  'checkout_ref', v_ref, 'checkout_count', v_n);

  for g in
    select store_id, max(vendor_id::text)::uuid as vendor_id, max(store_name) as store_name,
           jsonb_agg(line) as lines, sum(amount_kobo)::bigint as items_kobo, sum(qty)::int as qty
    from pg_temp._hemera_lines
    group by store_id
    order by max(store_name) nulls last
  loop
    v_i := v_i + 1;
    -- Last restaurant takes the rounding remainder, so the shares add up to the payment exactly.
    v_share := case when v_i = v_n then v_platform - v_given
                    when v_items = 0 then 0
                    else round(v_platform::numeric * g.items_kobo / v_items) end;
    v_given := v_given + v_share;

    declare
      v_comm  bigint := round(g.items_kobo * v_pct / 100);
      v_owed  bigint := g.items_kobo - round(g.items_kobo * v_pct / 100);
      v_cust  bigint := g.items_kobo + v_delivery + v_share;
      v_oref  text := case when v_n > 1 then v_ref || '-' || v_i else v_ref end;
      v_om    jsonb;
    begin
      v_om := v_base || jsonb_build_object(
        'ref', v_oref,
        'checkout_index', v_i,
        'store_id', g.store_id,
        'store_name', coalesce(g.store_name, 'Restaurant'),
        'title', coalesce(g.store_name, 'E-Chop Order'),
        'lines', g.lines,
        'items', g.qty,
        'subtotal', round(g.items_kobo / 100.0, 2),
        'delivery_fee', round(v_delivery / 100.0, 2),
        'service_fee', round(round(v_service::numeric * g.items_kobo / greatest(v_items, 1)) / 100.0, 2),
        'discount', round(round(v_discount::numeric * g.items_kobo / greatest(v_items, 1)) / 100.0, 2),
        'total', round(v_cust / 100.0, 2),
        'commission', round(v_comm / 100.0, 2),
        'restaurant_gets', round(v_owed / 100.0, 2)
      );
      -- The referral reward belongs to the checkout, not to every restaurant order.
      if v_i > 1 then v_om := v_om - 'referral_reward_id'; end if;

      select o.id::text into v_order_id from public.orders o
       where o.metadata->>'tx_ref' = p.tx_ref
         and coalesce(o.metadata->>'store_id', '') = coalesce(g.store_id::text, '')
       limit 1;

      if v_order_id is null then
        insert into public.orders (user_id, order_type, status, total_kobo, payout_kobo, checkout_id, vendor_id, metadata)
        values (
          p.user_id, 'echop', 'placed', g.items_kobo, v_owed, v_checkout_id,
          case when g.store_id is not null and public.hemera_store_sellable(g.store_id) then g.vendor_id end,
          v_om
        )
        returning id::text into v_order_id;
      end if;

      v_first_id := coalesce(v_first_id, v_order_id);
      v_comm_total := v_comm_total + v_comm;
      v_owed_total := v_owed_total + v_owed;
    end;
  end loop;

  update public.checkouts
     set commission_kobo = v_comm_total,
         restaurants_kobo = v_owed_total,
         platform_kobo = paid_kobo - v_owed_total
   where id = v_checkout_id;

  update public.pending_orders set status = 'created', order_id = v_first_id, error = null, updated_at = now()
   where tx_ref = p.tx_ref;

  return jsonb_build_object('ok', true, 'ref', v_ref, 'orders', v_n);
end;
$$;

revoke execute on function public.hemera_finalize_pending(text, bigint) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 5) When the payment is marked paid, create the orders
-------------------------------------------------------------------------------
drop trigger if exists wallet_tx_create_pending_order_trg on public.wallet_transactions;

create or replace function public.wallet_tx_create_pending_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.pending_orders;
begin
  if new.tx_ref is null or not public.hemera_is_paid_status(new.status) then return new; end if;
  if tg_op = 'UPDATE' and public.hemera_is_paid_status(old.status) then return new; end if;

  select * into p from public.pending_orders where tx_ref = new.tx_ref and status = 'waiting';
  if not found then return new; end if;

  -- Never let a problem here undo the payment update: on error the saved order is
  -- marked failed (with the reason) and the app tries again via hemera_complete_paid_order.
  begin
    if p.user_id is distinct from new.user_id then raise exception 'payment belongs to another account'; end if;
    if new.purpose is not null and new.purpose <> p.order_type then
      raise exception 'payment was for %, not %', new.purpose, p.order_type;
    end if;
    perform public.hemera_finalize_pending(p.tx_ref, new.amount_kobo);
  exception when others then
    update public.pending_orders set status = 'failed', error = left(sqlerrm, 500), updated_at = now()
     where tx_ref = p.tx_ref;
  end;
  return new;
end;
$$;

create trigger wallet_tx_create_pending_order_trg
  after insert or update of status on public.wallet_transactions
  for each row execute function public.wallet_tx_create_pending_order();

-------------------------------------------------------------------------------
-- 6) Called by the customer app after it sees the payment (safe to call many times)
-------------------------------------------------------------------------------
create or replace function public.hemera_complete_paid_order(
  p_tx_ref text, p_order_type text, p_amount_kobo bigint, p_metadata jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  w     record;
  p     public.pending_orders;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'Please sign in again.'); end if;

  select * into w from public.wallet_transactions where tx_ref = p_tx_ref limit 1;
  if not found or w.user_id is distinct from v_uid or not public.hemera_is_paid_status(w.status) then
    return jsonb_build_object('ok', false, 'error', 'payment_not_verified');
  end if;
  if w.purpose is not null and w.purpose <> p_order_type then
    return jsonb_build_object('ok', false, 'error', 'payment_not_verified');
  end if;

  -- Use the copy saved before payment; save one now if that didn't happen.
  select * into p from public.pending_orders where tx_ref = p_tx_ref;
  if not found then
    if p_order_type not in ('echop', 'ewash') or coalesce(p_amount_kobo, 0) <= 0 then
      return jsonb_build_object('ok', false, 'error', 'Order details are missing.');
    end if;
    insert into public.pending_orders (tx_ref, user_id, order_type, amount_kobo, metadata)
    values (p_tx_ref, v_uid, p_order_type, p_amount_kobo, coalesce(p_metadata, '{}'::jsonb));
  elsif p.user_id is distinct from v_uid then
    return jsonb_build_object('ok', false, 'error', 'payment_not_verified');
  elsif p.status = 'failed' then
    update public.pending_orders set status = 'waiting', error = null, updated_at = now() where tx_ref = p_tx_ref;
  end if;

  begin
    return public.hemera_finalize_pending(p_tx_ref, w.amount_kobo);
  exception when others then
    update public.pending_orders set status = 'failed', error = left(sqlerrm, 500), updated_at = now()
     where tx_ref = p_tx_ref;
    return jsonb_build_object('ok', false, 'error', sqlerrm);
  end;
end;
$$;

revoke execute on function public.hemera_complete_paid_order(text, text, bigint, jsonb) from public, anon;
grant execute on function public.hemera_complete_paid_order(text, text, bigint, jsonb) to authenticated;

-------------------------------------------------------------------------------
-- 7) E-Chop partners: switch "Accepting orders" on once (they never had the switch).
-------------------------------------------------------------------------------
create table if not exists public.hemera_migration_marks (key text primary key, done_at timestamptz default now());
alter table public.hemera_migration_marks enable row level security;

do $$
begin
  if not exists (select 1 from public.hemera_migration_marks where key = 'echop_accepting_on') then
    update public.vendors v set accepting_orders = true
     where coalesce(v.accepting_orders, false) = false
       and exists (select 1 from public.stores s where s.vendor_id = v.id);
    insert into public.hemera_migration_marks (key) values ('echop_accepting_on');
  end if;
end $$;
