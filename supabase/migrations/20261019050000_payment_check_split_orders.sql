-- =============================================================================
-- Payment check (orders_verify_transfer_payment) for multi-restaurant orders.
--
-- Your existing check requires each order's total to equal the whole payment.
-- One payment now makes one order per restaurant, each holding only that
-- restaurant's share, so that rule would reject them. This is your function
-- unchanged, plus one rule: orders the database splits from a payment
-- (hemera_finalize_pending) are checked against the checkout record instead.
-- Customers can't use it: only that database function turns it on.
--
-- Run after 20261019040000_order_dispatch.sql. Safe to run more than once.
-- =============================================================================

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
    ) or new.total_kobo > p.amount_kobo then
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
