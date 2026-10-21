-- =============================================================================
-- Hemera: close the money loopholes (2026-10-21)
--
--  1. Orders the app inserts itself must be paid by a verified transfer, and one payment can
--     only ever make one order (or one checkout). Food orders must go through checkout.
--  2. E-Chop discounts are worked out by the database from the promo code and the referral
--     reward, never from the amount the app sends. Promo uses are counted.
--     Promo codes can only be checked one at a time (no more listing every code).
--  3. A paid order that can't be created is refunded to the customer's Hemera wallet.
--  4. Laundry payouts are priced from laundry_prices and can't exceed what the customer paid.
--  5. No automatic refund when an order that was already delivered is cancelled.
--  6. Customer withdrawals: minimum ₦1,000; admin "Approve" marks it paid (money sent),
--     "Reject" puts the money back in the customer's wallet.
--  7. Partner payout requests can't exceed the partner's available balance (minimum ₦500).
--  8. Signed-in users can no longer read other people's profiles.
--  9. Plan purchases are no longer counted twice in Hemera earnings.
-- 10. Earnings summary also shows the money in Hemera's account (in − paid out).
-- Safe to run more than once.
-- =============================================================================

-------------------------------------------------------------------------------
-- 1) Orders inserted straight from the app
-------------------------------------------------------------------------------
-- Runs as the caller (not security definer), so current_user tells us who is inserting:
-- 'authenticated' = the app itself; anything else = a database function, the server or SQL editor.
create or replace function public.orders_guard_app_insert()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_ref   text := nullif(trim(coalesce(new.metadata->>'tx_ref', '')), '');
  v_split boolean := new.checkout_id is not null
                     and current_setting('hemera.finalizing', true) = coalesce(v_ref, '-');
begin
  if current_user in ('authenticated', 'anon') then
    if new.order_type = 'echop' then
      raise exception 'update_required: Please update the Hemera app to place food orders.';
    end if;
    if coalesce(new.metadata->>'payment_method', '') <> 'transfer' then
      raise exception 'payment_not_verified: this order has no payment';
    end if;
  end if;

  -- One payment, one order (a multi-restaurant checkout shares one payment on purpose).
  if v_ref is not null and coalesce(new.metadata->>'payment_method', '') = 'transfer' and not v_split
     and exists (select 1 from public.orders o where o.metadata->>'tx_ref' = v_ref) then
    raise exception 'payment_not_verified: this payment was already used for another order';
  end if;
  return new;
end;
$$;

drop trigger if exists orders_guard_app_insert_trg on public.orders;
create trigger orders_guard_app_insert_trg
  before insert on public.orders
  for each row execute function public.orders_guard_app_insert();

-------------------------------------------------------------------------------
-- 1b) Payment check: a discount can make the payment smaller than one restaurant's food
--     (replaces orders_verify_transfer_payment)
-------------------------------------------------------------------------------
create or replace function public.orders_verify_transfer_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  ref              text;
  expected_purpose text;
  kind             text := coalesce(new.metadata ->> 'kind', '');
  p                public.wallet_transactions%rowtype;
  claimed          numeric := new.total_kobo / 100.0;

  -- subscriptions
  v_price   integer;
  v_pct     integer;
  v_months  integer;
  v_ref_pct numeric;
  v_exact   numeric;
  s_down    numeric;
  s_up      numeric;
  v_allowed numeric[];

  -- pay-per-order pickups
  v_lines   jsonb := new.metadata -> 'lines';
  v_items   numeric;
  v_n       integer;
  v_known   integer;
  v_qty_ok  boolean;
  v_expect  numeric;
  v_express boolean := coalesce((new.metadata ->> 'express')::boolean, false);

  -- Set only inside hemera_finalize_pending (database), for the payment it is splitting.
  v_split   boolean := new.checkout_id is not null
                       and current_setting('hemera.finalizing', true) = (new.metadata ->> 'tx_ref');
begin
  if coalesce(new.metadata ->> 'payment_method', '') <> 'transfer' then
    return new;
  end if;

  -- 1. The payment itself must be real, successful, the user's own, for this kind of order,
  --    and for exactly the order total.
  ref := new.metadata ->> 'tx_ref';
  if ref is null or ref = '' then
    raise exception 'payment_not_verified: missing payment reference';
  end if;

  expected_purpose := case when kind = 'subscription' then 'subscription' else new.order_type end;

  select * into p from public.wallet_transactions where tx_ref = ref;

  if not found
     or p.user_id is distinct from new.user_id
     or p.type is distinct from 'credit'
     or p.status is distinct from 'success'
     or p.purpose is distinct from expected_purpose
     or (not v_split and p.amount_kobo is distinct from new.total_kobo) then
    raise exception 'payment_not_verified';
  end if;

  -- 1b. Restaurant orders made by the database from one multi-restaurant payment
  --     (hemera_finalize_pending): each order holds only its restaurant's share, so the
  --     payment must match the checkout record instead of this one order.
  if v_split then
    if not exists (
      select 1 from public.checkouts c
       where c.id = new.checkout_id and c.tx_ref = (new.metadata ->> 'tx_ref')
         and c.user_id = new.user_id and c.paid_kobo = p.amount_kobo
         and new.total_kobo <= c.items_kobo   -- a restaurant's food can't be more than the whole cart's food
    ) then
      raise exception 'payment_not_verified: checkout does not match the payment';
    end if;
  end if;

  -- 2. The amount must be the real price.

  -- Subscriptions (new, renewal and plan switch)
  if kind = 'subscription' then
    v_months := (new.metadata ->> 'duration_months')::integer;

    select pp.monthly_price_naira, d.save_pct
      into v_price, v_pct
    from public.plan_prices pp
    join public.plan_duration_discounts d on d.months = v_months
    where pp.plan_id = lower(trim(coalesce(new.metadata ->> 'plan_id', '')));

    if not found then
      raise exception 'payment_not_verified: unknown plan or duration';
    end if;

    select value into v_ref_pct from public.pricing_settings where key = 'referral_laundry_percent';
    v_ref_pct := coalesce(v_ref_pct, 0);

    -- The app rounds the discounted price to the nearest 100 naira. Floating-point arithmetic in the app
    -- can land either side when the exact value ends in 50, so both neighbours are accepted.
    v_exact := v_price::numeric * v_months * (100 - v_pct) / 100.0;
    s_down := ceil(v_exact / 100.0 - 0.5) * 100;
    s_up   := floor(v_exact / 100.0 + 0.5) * 100;

    -- Without a referral reward the total is the rounded price. With one, the percentage is taken off.
    v_allowed := array[
      s_down,
      s_up,
      s_down - round(s_down * v_ref_pct / 100.0),
      s_up   - round(s_up   * v_ref_pct / 100.0)
    ];

    if not (claimed = any (v_allowed)) then
      raise exception 'payment_not_verified: amount does not match the plan price';
    end if;

  -- Pay-per-order laundry pickups (created by the app after payment; they have no "kind")
  elsif new.order_type = 'ewash' and kind = '' then
    if v_lines is null or jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) = 0 then
      raise exception 'payment_not_verified: no items';
    end if;

    select coalesce(sum((e ->> 'qty')::integer * lp.price_naira), 0),
           count(*),
           count(lp.item_name),
           coalesce(bool_and((e ->> 'qty')::integer > 0), false)
      into v_items, v_n, v_known, v_qty_ok
    from jsonb_array_elements(v_lines) e
    left join public.laundry_prices lp on lp.item_name = e ->> 'name';

    if v_n = 0 or v_known <> v_n or not v_qty_ok then
      raise exception 'payment_not_verified: unknown item or quantity';
    end if;

    v_expect := v_items
      + coalesce((select value from public.pricing_settings where key = 'laundry_dispatch_fee'), 0)
      + coalesce((select value from public.pricing_settings where key = 'laundry_service_charge'), 0)
      + case when v_express
             then coalesce((select value from public.pricing_settings where key = 'laundry_express_fee'), 0)
             else 0 end;

    if claimed <> v_expect then
      raise exception 'payment_not_verified: amount does not match the order';
    end if;
  end if;

  -- 'plan_pickup' orders: the amount comes from schedule_plan_pickup itself, not from the app.
  -- 'echop' orders: not price-checked yet. Add a branch here once the menu price table is known.

  return new;
end;
$function$;


-------------------------------------------------------------------------------
-- 2) Checkout: discounts from the database (replaces hemera_finalize_pending)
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
  v_code         text;
  v_promo_pct    numeric;
  v_promo        bigint := 0;
  v_refd         bigint := 0;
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
  delete from pg_temp._hemera_lines where true;   -- "where true": Supabase blocks DELETE without WHERE from the app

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
  -- Discounts are worked out here from the promo code and the referral reward, never taken
  -- from the amount the app sends.
  v_code := upper(trim(coalesce(v_meta->>'promo_code', '')));
  if v_code <> '' then
    select pc.percent into v_promo_pct
      from public.promo_codes pc
     where upper(pc.code) = v_code and pc.is_active
       and (pc.expires_at is null or pc.expires_at > now())
       and (pc.max_uses is null or coalesce(pc.used_count, 0) < pc.max_uses)
     for update;
    if found then
      v_promo := (round(v_items / 100.0 * greatest(least(v_promo_pct, 100), 0) / 100.0) * 100)::bigint;
    else
      v_code := '';
    end if;
  end if;
  if coalesce(v_meta->>'referral_reward_id', '') <> '' and exists (
       select 1 from public.referrals r
        where r.id::text = v_meta->>'referral_reward_id' and r.referrer_id = p.user_id
          and r.status = 'claimed' and r.reward_type = 'food') then
    v_refd := least(round(public.hemera_pricing('referral_food_discount', 1000) * 100)::bigint,
                    greatest(v_items - v_promo, 0));
  else
    v_meta := v_meta - 'referral_reward_id';   -- no valid reward: nothing to redeem
  end if;
  v_discount := least(v_promo + v_refd, v_items);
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

  -- Count the promo code use once per checkout.
  if v_promo > 0 and v_code <> '' then
    update public.promo_codes set used_count = coalesce(used_count, 0) + 1 where upper(code) = v_code;
  end if;

  update public.pending_orders set status = 'created', order_id = v_first_id, error = null, updated_at = now()
   where tx_ref = p.tx_ref;

  return jsonb_build_object('ok', true, 'ref', v_ref, 'orders', v_n);
end;
$$;

revoke execute on function public.hemera_finalize_pending(text, bigint) from public, anon, authenticated;

-- The app checks one code at a time; the list of codes is no longer readable.
create or replace function public.hemera_check_promo(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('code', pc.code, 'percent', pc.percent, 'label', coalesce(pc.label, ''))
    from public.promo_codes pc
   where upper(pc.code) = upper(trim(coalesce(p_code, '')))
     and pc.is_active
     and (pc.expires_at is null or pc.expires_at > now())
     and (pc.max_uses is null or coalesce(pc.used_count, 0) < pc.max_uses)
   limit 1;
$$;
revoke execute on function public.hemera_check_promo(text) from public, anon;
grant execute on function public.hemera_check_promo(text) to authenticated;

drop policy if exists "anyone reads active promo codes" on public.promo_codes;

-------------------------------------------------------------------------------
-- 3) Paid but the order could not be created → refund to the Hemera wallet
-------------------------------------------------------------------------------
alter table public.pending_orders drop constraint if exists pending_orders_status_check;
alter table public.pending_orders add constraint pending_orders_status_check
  check (status in ('waiting', 'created', 'failed', 'refunded'));

create or replace function public.hemera_refund_failed_payment(p_tx_ref text, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  p        public.pending_orders;
  w        record;
  v_ref    text := 'ORDER-REFUND-' || p_tx_ref;
  v_before bigint;
  v_after  bigint;
begin
  -- Temporary database problems: leave it for a retry.
  if coalesce(p_reason, '') ~* '(deadlock|could not obtain lock|canceling statement|could not serialize|timeout)' then
    return false;
  end if;

  select * into p from public.pending_orders where tx_ref = p_tx_ref for update;
  if not found or p.status in ('created', 'refunded') then return false; end if;

  select * into w from public.wallet_transactions where tx_ref = p_tx_ref limit 1;
  if not found or not public.hemera_is_paid_status(w.status) or w.user_id is distinct from p.user_id then
    return false;
  end if;
  if exists (select 1 from public.orders o where o.metadata->>'tx_ref' = p_tx_ref) then return false; end if;
  if exists (select 1 from public.wallet_transactions x where x.tx_ref = v_ref) then return false; end if;

  select balance_kobo into v_before from public.wallets where user_id = p.user_id for update;
  if not found then
    insert into public.wallets (user_id, balance_kobo) values (p.user_id, 0);
    v_before := 0;
  end if;
  begin
    insert into public.wallet_transactions (user_id, tx_ref, title, amount_kobo, status, purpose, type)
    values (p.user_id, v_ref, 'Refund: order could not be created', w.amount_kobo, 'success', 'refund', 'credit');
  exception when check_violation then
    insert into public.wallet_transactions (user_id, tx_ref, title, amount_kobo, status, type)
    values (p.user_id, v_ref, 'Refund: order could not be created', w.amount_kobo, 'success', 'credit');
  end;
  -- If the project already credits the wallet when a credit is recorded, don't add it twice.
  select balance_kobo into v_after from public.wallets where user_id = p.user_id;
  if coalesce(v_after, 0) < coalesce(v_before, 0) + w.amount_kobo then
    update public.wallets set balance_kobo = coalesce(balance_kobo, 0) + w.amount_kobo where user_id = p.user_id;
  end if;

  update public.pending_orders set status = 'refunded', error = left(p_reason, 500), updated_at = now()
   where tx_ref = p_tx_ref;

  perform public.hemera_notify('failed_refund:' || p_tx_ref, 'customer', 'refund',
    'Refunded to your wallet',
    'We could not create your order, so ₦' || to_char(w.amount_kobo / 100.0, 'FM999,999,990')
      || ' has been refunded to your Hemera wallet. You can use it to order again or withdraw it.',
    p.user_id, null, null, null, 'normal', jsonb_build_object('tx_ref', p_tx_ref));
  perform public.hemera_notify('failed_refund_admin:' || p_tx_ref, 'admin', 'refund',
    'Paid order could not be created',
    'Payment ' || p_tx_ref || ' was refunded to the customer''s wallet. Reason: ' || left(coalesce(p_reason, ''), 200),
    p.user_id, null, null, null, 'normal');
  return true;
end;
$$;
revoke execute on function public.hemera_refund_failed_payment(text, text) from public, anon, authenticated;

create or replace function public.wallet_tx_create_pending_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  p     public.pending_orders;
  v_err text;
begin
  if new.tx_ref is null or not public.hemera_is_paid_status(new.status) then return new; end if;
  if tg_op = 'UPDATE' and public.hemera_is_paid_status(old.status) then return new; end if;

  select * into p from public.pending_orders where tx_ref = new.tx_ref and status = 'waiting';
  if not found then return new; end if;

  -- Never let a problem here undo the payment update.
  begin
    if p.user_id is distinct from new.user_id then raise exception 'payment belongs to another account'; end if;
    if new.purpose is not null and new.purpose <> p.order_type then
      raise exception 'payment was for %, not %', new.purpose, p.order_type;
    end if;
    perform public.hemera_finalize_pending(p.tx_ref, new.amount_kobo);
  exception when others then
    v_err := sqlerrm;
    update public.pending_orders set status = 'failed', error = left(v_err, 500), updated_at = now()
     where tx_ref = p.tx_ref;
    begin
      if p.user_id = new.user_id then
        perform public.hemera_refund_failed_payment(p.tx_ref, v_err);
      end if;
    exception when others then
      raise warning 'refund after failed order % failed: %', p.tx_ref, sqlerrm;
    end;
  end;
  return new;
end;
$$;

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
  v_err text;
  v_refunded_msg text := 'We could not create this order, so the payment was refunded to your Hemera wallet.';
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'Please sign in again.'); end if;

  select * into w from public.wallet_transactions where tx_ref = p_tx_ref limit 1;
  if not found or w.user_id is distinct from v_uid or not public.hemera_is_paid_status(w.status) then
    return jsonb_build_object('ok', false, 'error', 'payment_not_verified');
  end if;
  if w.purpose is not null and w.purpose <> p_order_type then
    return jsonb_build_object('ok', false, 'error', 'payment_not_verified');
  end if;

  select * into p from public.pending_orders where tx_ref = p_tx_ref;
  if not found then
    if p_order_type not in ('echop', 'ewash') or coalesce(p_amount_kobo, 0) <= 0 then
      return jsonb_build_object('ok', false, 'error', 'Order details are missing.');
    end if;
    insert into public.pending_orders (tx_ref, user_id, order_type, amount_kobo, metadata)
    values (p_tx_ref, v_uid, p_order_type, p_amount_kobo, coalesce(p_metadata, '{}'::jsonb));
  elsif p.user_id is distinct from v_uid then
    return jsonb_build_object('ok', false, 'error', 'payment_not_verified');
  elsif p.status = 'refunded' then
    return jsonb_build_object('ok', false, 'refunded', true, 'error', v_refunded_msg);
  elsif p.status = 'failed' then
    update public.pending_orders set status = 'waiting', error = null, updated_at = now() where tx_ref = p_tx_ref;
  end if;

  begin
    return public.hemera_finalize_pending(p_tx_ref, w.amount_kobo);
  exception when others then
    v_err := sqlerrm;
    update public.pending_orders set status = 'failed', error = left(v_err, 500), updated_at = now()
     where tx_ref = p_tx_ref;
    if public.hemera_refund_failed_payment(p_tx_ref, v_err) then
      return jsonb_build_object('ok', false, 'refunded', true, 'error', v_refunded_msg);
    end if;
    return jsonb_build_object('ok', false, 'error', v_err);
  end;
end;
$$;
revoke execute on function public.hemera_complete_paid_order(text, text, bigint, jsonb) from public, anon;
grant execute on function public.hemera_complete_paid_order(text, text, bigint, jsonb) to authenticated;

-------------------------------------------------------------------------------
-- 4) Laundry payouts (replaces orders_ewash_payout)
-------------------------------------------------------------------------------
create or replace function public.orders_ewash_payout()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sub  bigint;
  v_pct  numeric;
  v_comm bigint;
begin
  if new.order_type <> 'ewash' or new.payout_kobo is not null or not (coalesce(new.metadata, '{}'::jsonb) ? 'subtotal') then
    return new;
  end if;
  -- Laundry items priced from the Pricing table (laundry_prices), never from the app.
  select coalesce(sum(greatest(public.hemera_num(e->>'qty'), 0) * lp.price_naira), 0) * 100
    into v_sub
    from jsonb_array_elements(case when jsonb_typeof(new.metadata->'lines') = 'array'
                                   then new.metadata->'lines' else '[]'::jsonb end) e
    join public.laundry_prices lp on lp.item_name = e->>'name';
  v_sub  := least(greatest(coalesce(v_sub, 0), 0), greatest(coalesce(new.total_kobo, 0), 0));
  v_pct  := greatest(least(public.hemera_pricing('ewash_commission_percent', 0), 100), 0);
  v_comm := round(v_sub * v_pct / 100);
  new.payout_kobo := v_sub - v_comm;
  new.metadata := new.metadata || jsonb_build_object(
    'commission', round(v_comm / 100.0, 2),
    'commission_percent', v_pct,
    'laundry_gets', round((v_sub - v_comm) / 100.0, 2));
  return new;
end;
$$;

-------------------------------------------------------------------------------
-- 5) No automatic refund after delivery (replaces orders_status_after)
-------------------------------------------------------------------------------
create or replace function public.orders_status_after()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_ref text := coalesce(new.metadata->>'ref', left(new.id::text, 8));
begin
  if new.status is not distinct from old.status then return new; end if;

  begin
    -- No automatic refund once the food was delivered: a later cancel is decided by a person.
    if new.order_type = 'echop' and public.hemera_status_dead(new.status) and not public.hemera_status_dead(old.status)
       and public.hemera_status_rank(old.order_type, old.status) < 6 then
      if lower(new.status) = 'timed_out' then
        perform public.hemera_notify('timeout:' || new.id, 'admin', 'timed_out',
          'Not accepted in time: #' || v_ref,
          coalesce(new.metadata->>'store_name', 'A restaurant') || ' did not accept within the time limit. The customer was refunded to their wallet.',
          new.user_id, new.vendor_id, new.checkout_id, new.id, 'high');
        perform public.hemera_notify('timeout_partner:' || new.id, 'partner', 'timed_out',
          'Order #' || v_ref || ' timed out',
          'You did not accept this order in time, so it was cancelled and the customer refunded.',
          null, new.vendor_id, new.checkout_id, new.id);
      elsif lower(new.status) in ('rejected', 'cancelled_by_vendor') then
        perform public.hemera_notify('rejected:' || new.id, 'admin', 'rejected',
          'Restaurant rejected #' || v_ref,
          coalesce(new.metadata->>'store_name', 'A restaurant') || ' rejected this order. The customer was refunded to their wallet.',
          new.user_id, new.vendor_id, new.checkout_id, new.id, 'normal');
      end if;
      perform public.hemera_refund_order(new.id, lower(new.status));
    end if;

    if new.checkout_id is not null then
      perform public.hemera_checkout_progress(new.checkout_id);
    end if;
  exception when others then
    raise warning 'order follow-up failed for %: %', new.id, sqlerrm;   -- never block the status change
  end;
  return new;
end;
$$;

-------------------------------------------------------------------------------
-- 6) Customer withdrawals
-------------------------------------------------------------------------------
create or replace function public.request_withdrawal(p_amount_kobo bigint, p_bank_account_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id    uuid := auth.uid();
  v_balance    bigint;
  v_request_id uuid;
  v_tx_ref     text;
begin
  if v_user_id is null then raise exception 'not_authenticated'; end if;
  if p_amount_kobo is null or p_amount_kobo < 100000 then   -- ₦1,000 minimum, never zero or negative
    raise exception 'minimum_amount: the minimum withdrawal is ₦1,000';
  end if;

  select balance_kobo into v_balance from public.wallets where user_id = v_user_id for update;
  if v_balance is null or v_balance < p_amount_kobo then
    raise exception 'insufficient_balance';
  end if;

  if not exists (select 1 from public.bank_accounts where id = p_bank_account_id and user_id = v_user_id) then
    raise exception 'bank_account_not_found';
  end if;

  v_tx_ref := 'WD-' || replace(gen_random_uuid()::text, '-', '');

  -- The wallet goes down as soon as the customer asks. Reject puts it back.
  update public.wallets set balance_kobo = balance_kobo - p_amount_kobo, updated_at = now()
   where user_id = v_user_id;

  insert into public.withdrawal_requests (user_id, bank_account_id, amount_kobo, tx_ref, status)
  values (v_user_id, p_bank_account_id, p_amount_kobo, v_tx_ref, 'pending')
  returning id into v_request_id;

  insert into public.wallet_transactions (user_id, amount_kobo, type, status, tx_ref)
  values (v_user_id, p_amount_kobo, 'debit', 'pending', v_tx_ref);

  return v_request_id;
end;
$$;
revoke execute on function public.request_withdrawal(bigint, uuid) from public, anon;
grant execute on function public.request_withdrawal(bigint, uuid) to authenticated;

alter table public.withdrawal_requests drop constraint if exists withdrawal_requests_status_check;
alter table public.withdrawal_requests add constraint withdrawal_requests_status_check
  check (status in ('pending', 'processing', 'approved', 'paid', 'completed', 'failed', 'rejected', 'cancelled'));

-- Admin dashboard: approve = the money was sent (status paid); reject = money back to the wallet.
create or replace function public.hemera_admin_settle_withdrawal(
  p_id uuid, p_action text, p_admin uuid default null, p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w public.withdrawal_requests%rowtype;
begin
  if p_action not in ('approve', 'reject') then
    return jsonb_build_object('ok', false, 'error', 'Unknown action');
  end if;
  select * into w from public.withdrawal_requests where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'Withdrawal not found'); end if;
  if w.status <> 'pending' then
    return jsonb_build_object('ok', false, 'error', 'This request is already ' || w.status || '.');
  end if;

  if p_action = 'approve' then
    update public.withdrawal_requests
       set status = 'paid', reviewed_by = p_admin, reviewed_at = now()
     where id = w.id;
    update public.wallet_transactions set status = 'success' where tx_ref = w.tx_ref and type = 'debit';
    perform public.hemera_notify('withdrawal:' || w.id || ':paid', 'customer', 'withdrawal',
      'Withdrawal sent',
      '₦' || to_char(w.amount_kobo / 100.0, 'FM999,999,990') || ' has been sent to your bank account.',
      w.user_id, null, null, null, 'normal', jsonb_build_object('withdrawal_id', w.id));
    return jsonb_build_object('ok', true, 'status', 'paid');
  end if;

  if length(trim(coalesce(p_reason, ''))) < 3 then
    return jsonb_build_object('ok', false, 'error', 'A rejection reason is required (at least 3 characters).');
  end if;
  update public.withdrawal_requests
     set status = 'rejected', reviewed_by = p_admin, reviewed_at = now(), rejection_reason = trim(p_reason)
   where id = w.id;
  update public.wallet_transactions set status = 'failed' where tx_ref = w.tx_ref and type = 'debit';
  perform public.apply_wallet_effect(w.user_id, w.tx_ref, 'withdrawal_refund', w.amount_kobo);
  perform public.hemera_notify('withdrawal:' || w.id || ':rejected', 'customer', 'withdrawal',
    'Withdrawal not approved',
    '₦' || to_char(w.amount_kobo / 100.0, 'FM999,999,990') || ' is back in your Hemera wallet. Reason: ' || trim(p_reason),
    w.user_id, null, null, null, 'normal', jsonb_build_object('withdrawal_id', w.id));
  return jsonb_build_object('ok', true, 'status', 'rejected');
end;
$$;
revoke execute on function public.hemera_admin_settle_withdrawal(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.hemera_admin_settle_withdrawal(uuid, text, uuid, text) to service_role;

-------------------------------------------------------------------------------
-- 7) Partner payout requests
-------------------------------------------------------------------------------
create or replace function public.vendor_payouts_guard_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_earned bigint;
  v_out    bigint;
begin
  if coalesce(auth.role(), '') <> 'authenticated' then return new; end if;   -- admin server / SQL editor
  if public.hemera_is_privileged() then return new; end if;

  perform 1 from public.vendors where id = new.vendor_id for update;   -- one request at a time

  if new.amount_kobo is null or new.amount_kobo < 50000 then
    raise exception 'minimum_amount: the minimum payout is ₦500';
  end if;

  select coalesce(sum(coalesce(o.payout_kobo, o.total_kobo, 0)), 0) into v_earned
    from public.orders o
   where o.vendor_id = new.vendor_id and lower(coalesce(o.status, '')) in ('delivered', 'completed');
  select coalesce(sum(p.amount_kobo), 0) into v_out
    from public.vendor_payouts p
   where p.vendor_id = new.vendor_id and lower(coalesce(p.status, '')) in ('pending', 'processing', 'paid');

  if new.amount_kobo > v_earned - v_out then
    raise exception 'insufficient_balance: the amount is more than your available balance';
  end if;
  new.status := 'pending';
  return new;
end;
$$;

drop trigger if exists vendor_payouts_guard_request_trg on public.vendor_payouts;
create trigger vendor_payouts_guard_request_trg
  before insert on public.vendor_payouts
  for each row execute function public.vendor_payouts_guard_request();

-------------------------------------------------------------------------------
-- 8) Profiles are private
-------------------------------------------------------------------------------
drop policy if exists "Profiles are viewable by signed-in users" on public.profiles;

-------------------------------------------------------------------------------
-- 9) Hemera earnings: plan purchases counted once (replaces hemera_record_earning)
-------------------------------------------------------------------------------
create or replace function public.hemera_record_earning(p_order uuid, p_when timestamptz default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  o         record;
  v_paid    bigint;
  v_partner bigint;
  v_comm    bigint;
  v_disc    bigint;
  v_keep    bigint;
  v_when    timestamptz;
begin
  select * into o from public.orders where id = p_order;
  if not found or o.order_type not in ('echop', 'ewash') then return; end if;
  -- Plan purchases are recorded from the payment itself (source 'subscription').
  if coalesce(o.metadata->>'kind', '') = 'subscription' then return; end if;

  v_paid := case when o.metadata ? 'checkout_ref' and coalesce(o.metadata->>'total', '') <> ''
                 then round(public.hemera_num(o.metadata->>'total') * 100)
                 else coalesce(o.total_kobo, 0) end;
  -- Same rule as the partner wallet: a partner is owed payout_kobo (or the order total on older orders).
  v_partner := case when o.vendor_id is null then 0 else coalesce(o.payout_kobo, o.total_kobo, 0) end;
  v_comm    := case when o.payout_kobo is null then 0 else round(public.hemera_num(o.metadata->>'commission') * 100) end;
  v_disc    := round(public.hemera_num(o.metadata->>'discount') * 100);
  v_keep    := v_paid - v_partner;
  v_when    := coalesce(p_when,
                        nullif(to_jsonb(o)->>'status_updated_at', '')::timestamptz,
                        nullif(to_jsonb(o)->>'updated_at', '')::timestamptz,
                        o.created_at, now());

  insert into public.platform_earnings
    (source, order_id, checkout_id, user_id, vendor_id, ref, customer_paid_kobo, partner_kobo,
     commission_kobo, fees_kobo, discount_kobo, amount_kobo, earned_at)
  values
    (o.order_type || '_order', o.id, o.checkout_id, o.user_id, o.vendor_id,
     coalesce(o.metadata->>'ref', left(o.id::text, 8)),
     v_paid, v_partner, v_comm, v_keep - v_comm + v_disc, v_disc, v_keep, v_when)
  on conflict (order_id) do nothing;
end;
$$;
revoke execute on function public.hemera_record_earning(uuid, timestamptz) from public, anon, authenticated;

delete from public.platform_earnings pe
 using public.orders o
 where pe.order_id = o.id and coalesce(o.metadata->>'kind', '') = 'subscription';

-------------------------------------------------------------------------------
-- 10) Earnings summary with the money in Hemera's account
-------------------------------------------------------------------------------
create or replace function public.hemera_earnings_summary(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with e as (
    select * from public.platform_earnings
     where (p_from is null or earned_at >= p_from) and (p_to is null or earned_at < p_to)
  ),
  open_orders as (
    select o.*,
           (case when o.metadata ? 'checkout_ref' and coalesce(o.metadata->>'total', '') <> ''
                 then round(public.hemera_num(o.metadata->>'total') * 100)
                 else coalesce(o.total_kobo, 0) end)
           - (case when o.vendor_id is null then 0 else coalesce(o.payout_kobo, o.total_kobo, 0) end) as keep_kobo
      from public.orders o
     where o.order_type in ('echop', 'ewash')
       and not public.hemera_status_dead(o.status)
       and public.hemera_status_rank(o.order_type, o.status) < (case when o.order_type = 'ewash' then 7 else 6 end)
       and (o.checkout_id is not null or o.payout_kobo is not null)
  )
  select jsonb_build_object(
    'balance_kobo',      (select coalesce(sum(amount_kobo), 0) from public.platform_earnings),
    -- Money that really came in and went out of Hemera's account.
    'cash', jsonb_build_object(
      'in_kobo',          (select coalesce(sum(w.amount_kobo), 0) from public.wallet_transactions w
                            where w.type = 'credit' and w.status = 'success' and w.tx_ref like 'HEM-%'),
      'partners_paid_kobo', (select coalesce(sum(v.amount_kobo), 0) from public.vendor_payouts v
                            where lower(coalesce(v.status, '')) = 'paid'),
      'customers_paid_kobo', (select coalesce(sum(r.amount_kobo), 0) from public.withdrawal_requests r
                            where lower(coalesce(r.status, '')) in ('paid', 'completed')),
      'owed_partners_kobo', greatest(
                            (select coalesce(sum(coalesce(o.payout_kobo, o.total_kobo, 0)), 0) from public.orders o
                              where o.vendor_id is not null and lower(coalesce(o.status, '')) in ('delivered', 'completed'))
                          - (select coalesce(sum(v.amount_kobo), 0) from public.vendor_payouts v
                              where lower(coalesce(v.status, '')) = 'paid'), 0),
      'customer_wallets_kobo', (select coalesce(sum(greatest(balance_kobo, 0)), 0) from public.wallets)
                          + (select coalesce(sum(r.amount_kobo), 0) from public.withdrawal_requests r
                              where lower(coalesce(r.status, '')) in ('pending', 'approved', 'processing'))
    ),
    'today_kobo',        (select coalesce(sum(amount_kobo), 0) from public.platform_earnings
                           where earned_at >= date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos'),
    'month_kobo',        (select coalesce(sum(amount_kobo), 0) from public.platform_earnings
                           where earned_at >= date_trunc('month', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos'),
    'range', jsonb_build_object(
      'amount_kobo',     (select coalesce(sum(amount_kobo), 0) from e),
      'paid_kobo',       (select coalesce(sum(customer_paid_kobo), 0) from e),
      'partner_kobo',    (select coalesce(sum(partner_kobo), 0) from e),
      'commission_kobo', (select coalesce(sum(commission_kobo), 0) from e where source <> 'subscription'),
      'fees_kobo',       (select coalesce(sum(fees_kobo), 0) from e where source <> 'subscription'),
      'discount_kobo',   (select coalesce(sum(discount_kobo), 0) from e),
      'subscriptions_kobo', (select coalesce(sum(amount_kobo), 0) from e where source = 'subscription'),
      'echop_kobo',      (select coalesce(sum(amount_kobo), 0) from e where source = 'echop_order'),
      'ewash_kobo',      (select coalesce(sum(amount_kobo), 0) from e where source = 'ewash_order'),
      'count',           (select count(*) from e)
    ),
    'in_progress', jsonb_build_object(
      'amount_kobo', (select coalesce(sum(keep_kobo), 0) from open_orders),
      'count',       (select count(*) from open_orders)
    ),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'amount_kobo', coalesce(x.s, 0)) order by d), '[]'::jsonb)
                from generate_series((now() at time zone 'Africa/Lagos')::date - 13, (now() at time zone 'Africa/Lagos')::date, interval '1 day') d
                left join (select (earned_at at time zone 'Africa/Lagos')::date as day, sum(amount_kobo) s
                             from public.platform_earnings group by 1) x on x.day = d::date)
  );
$$;

revoke execute on function public.hemera_earnings_summary(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.hemera_earnings_summary(timestamptz, timestamptz) to service_role;

notify pgrst, 'reload schema';

select 'Loophole fixes installed' as result;
