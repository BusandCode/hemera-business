-- =============================================================================
-- Hemera: more push notifications + Hemera earnings (admin wallet)
--
-- 1) Customer push for every remaining order step
--    • E-Chop: "Out for delivery" and "Delivered" (once per checkout when it has several
--      restaurants). Older single orders (no checkout) also get Accepted / Ready / Picked up.
--    • E-Wash: every step (accepted, collected, at laundry, washing, ready, out for delivery,
--      delivered, cancelled).
-- 2) Phone push for partners (Hemera Business). Every partner notice (vendor_notifications)
--    is also pushed to the partner's phones, respecting their notification settings.
--    New orders, reminders and timeouts play the "new order" sound (channel new_orders).
-- 3) E-Wash payout: the laundry gets the laundry items (subtotal) minus the E-Wash commission
--    (admin Pricing: ewash_commission_percent, default 0). Hemera keeps the pickup/delivery,
--    service and express fees. Only for new orders; older orders stay as they are.
-- 4) Hemera earnings: when an order is delivered, what Hemera keeps (customer paid − partner
--    payout) is recorded in public.platform_earnings. Subscription payments are recorded too.
--    Cancelled/refunded or moved back from Delivered → the entry is removed.
--
-- Safe to run more than once.
-- =============================================================================

-------------------------------------------------------------------------------
-- 0) Helpers
-------------------------------------------------------------------------------
create or replace function public.hemera_num(p text)
returns numeric language plpgsql immutable as $$
begin
  return coalesce(nullif(trim(p), '')::numeric, 0);
exception when others then
  return 0;
end;
$$;

do $$
begin
  insert into public.pricing_settings (key, value) values ('ewash_commission_percent', '0');
exception
  when unique_violation then null;
  when others then raise notice 'Could not add ewash_commission_percent to pricing_settings: %', sqlerrm;
end;
$$;

-------------------------------------------------------------------------------
-- 1) Partner push tokens (Hemera Business devices)
-------------------------------------------------------------------------------
create table if not exists public.partner_push_tokens (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  vendor_id       uuid references public.vendors (id) on delete cascade,
  expo_push_token text not null unique,
  platform        text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists partner_push_tokens_vendor_idx on public.partner_push_tokens (vendor_id);
create index if not exists partner_push_tokens_user_idx on public.partner_push_tokens (user_id);

alter table public.partner_push_tokens enable row level security;
drop policy if exists partner_push_tokens_own on public.partner_push_tokens;
create policy partner_push_tokens_own on public.partner_push_tokens
  for select to authenticated using (user_id = auth.uid());
grant select on public.partner_push_tokens to authenticated;

-- The app calls this after sign-in. A phone belongs to whoever signed in on it last.
create or replace function public.hemera_register_partner_push(p_token text, p_platform text default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare v_vendor uuid;
begin
  if auth.uid() is null or coalesce(trim(p_token), '') = '' then return false; end if;
  select v.id into v_vendor from public.vendors v where v.user_id = auth.uid()
   order by (to_jsonb(v)->>'created_at') desc nulls last limit 1;
  insert into public.partner_push_tokens (user_id, vendor_id, expo_push_token, platform, updated_at)
  values (auth.uid(), v_vendor, trim(p_token), p_platform, now())
  on conflict (expo_push_token) do update
    set user_id = excluded.user_id, vendor_id = excluded.vendor_id,
        platform = excluded.platform, updated_at = now();
  return true;
end;
$$;

-- The app calls this when signing out, so the phone stops getting that partner's alerts.
create or replace function public.hemera_unregister_partner_push(p_token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then return false; end if;
  delete from public.partner_push_tokens where expo_push_token = trim(p_token) and user_id = auth.uid();
  return true;
end;
$$;

revoke execute on function public.hemera_register_partner_push(text, text) from public, anon;
revoke execute on function public.hemera_unregister_partner_push(text) from public, anon;
grant execute on function public.hemera_register_partner_push(text, text) to authenticated;
grant execute on function public.hemera_unregister_partner_push(text) to authenticated;

-------------------------------------------------------------------------------
-- 2) Push a partner notice to the partner's phones
-------------------------------------------------------------------------------
create or replace function public.hemera_push_partner(
  p_vendor uuid, p_title text, p_body text, p_kind text default 'order', p_data jsonb default '{}'::jsonb
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user    uuid;
  v_tok     text;
  v_n       int := 0;
  v_set     jsonb;
  v_kind    text := lower(coalesce(p_kind, 'order'));
  v_channel text;
begin
  if p_vendor is null then return 0; end if;
  select user_id into v_user from public.vendors where id = p_vendor;

  -- The partner's own settings (Notification settings screen in Hemera Business).
  if to_regclass('public.vendor_notification_settings') is not null then
    execute 'select to_jsonb(s) from public.vendor_notification_settings s where s.vendor_id = $1 limit 1'
      into v_set using p_vendor;
    if v_set is not null then
      if (v_set->>'push_enabled') = 'false' then return 0; end if;
      if v_kind = 'order'  and (v_set->>'order_updates')  = 'false' then return 0; end if;
      if v_kind = 'payout' and (v_set->>'payout_updates') = 'false' then return 0; end if;
      if v_kind = 'store'  and (v_set->>'store_updates')  = 'false' then return 0; end if;
    end if;
  end if;

  v_channel := case when v_kind = 'order' then 'new_orders' else 'default' end;

  for v_tok in
    select distinct expo_push_token from public.partner_push_tokens
     where vendor_id = p_vendor or (v_user is not null and user_id = v_user)
  loop
    perform net.http_post(
      url     := 'https://exp.host/--/api/v2/push/send',
      body    := jsonb_build_object(
                   'to', v_tok, 'title', p_title, 'body', p_body,
                   'sound', case when v_kind = 'order' then 'new_order.wav' else 'default' end,
                   'priority', 'high', 'channelId', v_channel,
                   'data', coalesce(p_data, '{}'::jsonb) || jsonb_build_object('kind', v_kind)),
      headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json')
    );
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

revoke execute on function public.hemera_push_partner(uuid, text, text, text, jsonb) from public, anon, authenticated;

-- Every partner notice → phone push.
create or replace function public.vendor_notifications_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    perform public.hemera_push_partner(new.vendor_id, new.title, new.body, new.kind,
      jsonb_build_object('notification_id', new.id));
  exception when others then
    raise warning 'partner push failed for %: %', new.id, sqlerrm;   -- never block the notice
  end;
  return new;
end;
$$;

drop trigger if exists vendor_notifications_push_trg on public.vendor_notifications;
create trigger vendor_notifications_push_trg
  after insert on public.vendor_notifications
  for each row execute function public.vendor_notifications_push();

-------------------------------------------------------------------------------
-- 3) Customer messages for the remaining steps
-------------------------------------------------------------------------------
create or replace function public.orders_customer_updates()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref   text := coalesce(new.metadata->>'ref', left(new.id::text, 8));
  r_old   int  := public.hemera_status_rank(old.order_type, old.status);
  r_new   int  := public.hemera_status_rank(new.order_type, new.status);
  v_data  jsonb := jsonb_build_object('order_id', new.id, 'ref', v_ref, 'order_type', new.order_type);
  v_left  int;
  v_title text;
  v_body  text;
begin
  if new.status is not distinct from old.status or new.user_id is null then return new; end if;

  begin
    ------------------------------------------------------------------ E-Chop
    if new.order_type = 'echop' and r_new > r_old and r_new >= 1 then
      if new.checkout_id is not null then
        -- Accepted / ready / picked up are already sent per checkout. Add out for delivery
        -- and delivered, once every restaurant in the checkout has reached that step.
        if r_new in (5, 6) then
          select count(*) into v_left from public.orders x
           where x.checkout_id = new.checkout_id and x.id <> new.id
             and not public.hemera_status_dead(x.status)
             and public.hemera_status_rank(x.order_type, x.status) < r_new;
          if v_left = 0 then
            if r_new = 5 then
              perform public.hemera_notify('checkout:' || new.checkout_id || ':out_for_delivery', 'customer', 'out_for_delivery',
                'Rider is on the way to you',
                'Your order is out for delivery. Please keep your phone close so the rider can reach you.',
                new.user_id, null, new.checkout_id, new.id, 'normal', v_data);
            else
              perform public.hemera_notify('checkout:' || new.checkout_id || ':delivered', 'customer', 'delivered',
                'Order delivered',
                'Your order has been delivered. Enjoy your meal, and thank you for using Hemera!',
                new.user_id, null, new.checkout_id, new.id, 'normal', v_data);
            end if;
          end if;
        end if;
      else
        -- Older single orders: one message per step.
        v_title := case r_new
          when 1 then 'Order accepted' when 2 then 'Preparing your food' when 3 then 'Ready for pickup'
          when 4 then 'On the way' when 5 then 'Rider is on the way to you' when 6 then 'Order delivered' end;
        v_body := case r_new
          when 1 then 'The kitchen has accepted your order #' || v_ref || '.'
          when 2 then 'Your order #' || v_ref || ' is being prepared.'
          when 3 then 'Your food is freshly prepared and ready for pickup!'
          when 4 then 'Your food has been collected by the driver and is on its way!'
          when 5 then 'Your order is out for delivery. Please keep your phone close.'
          when 6 then 'Your order has been delivered. Enjoy your meal!' end;
        if v_title is not null then
          perform public.hemera_notify('order:' || new.id || ':' || r_new, 'customer', 'order_step',
            v_title, v_body, new.user_id, null, null, new.id, 'normal', v_data);
        end if;
      end if;

    ------------------------------------------------------------------ E-Wash
    elsif new.order_type = 'ewash' then
      if r_new = -1 and r_old <> -1 then
        perform public.hemera_notify('order:' || new.id || ':cancelled', 'customer', 'order_step',
          'Pickup cancelled',
          'Your E-Wash pickup #' || v_ref || ' was cancelled. Contact support if you have any questions.',
          new.user_id, null, null, new.id, 'normal', v_data);
      elsif r_new > r_old and r_new >= 1 then
        v_title := case r_new
          when 1 then 'Pickup confirmed' when 2 then 'Clothes collected' when 3 then 'At the laundry'
          when 4 then 'Washing in progress' when 5 then 'Your clothes are ready'
          when 6 then 'Out for delivery' when 7 then 'Clothes delivered' end;
        v_body := case r_new
          when 1 then 'A laundry partner has accepted your pickup #' || v_ref || '. A Hemera rider will collect your clothes at your chosen time.'
          when 2 then 'Our rider has collected your clothes and is taking them to the laundry.'
          when 3 then 'Your clothes have arrived at the laundry.'
          when 4 then 'Your clothes are being cleaned.'
          when 5 then 'Your clothes are clean and ready. We will deliver them to you soon.'
          when 6 then 'Your clean clothes are on their way back to you. Please keep your phone close.'
          when 7 then 'Your clothes have been delivered. Thank you for using Hemera E-Wash!' end;
        if v_title is not null then
          perform public.hemera_notify('order:' || new.id || ':' || r_new, 'customer', 'order_step',
            v_title, v_body, new.user_id, null, null, new.id, 'normal', v_data);
        end if;
      end if;
    end if;
  exception when others then
    raise warning 'customer update failed for %: %', new.id, sqlerrm;   -- never block the status change
  end;
  return new;
end;
$$;

drop trigger if exists orders_customer_updates_trg on public.orders;
create trigger orders_customer_updates_trg
  after update of status on public.orders
  for each row execute function public.orders_customer_updates();

-------------------------------------------------------------------------------
-- 4) E-Wash payout (new orders)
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
  v_sub  := greatest(round(public.hemera_num(new.metadata->>'subtotal') * 100), 0);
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

drop trigger if exists orders_ewash_payout_trg on public.orders;
create trigger orders_ewash_payout_trg
  before insert on public.orders
  for each row execute function public.orders_ewash_payout();

-------------------------------------------------------------------------------
-- 5) Hemera earnings (admin wallet)
-------------------------------------------------------------------------------
create table if not exists public.platform_earnings (
  id                 uuid primary key default gen_random_uuid(),
  source             text not null,                 -- echop_order | ewash_order | subscription
  order_id           uuid unique references public.orders (id) on delete cascade,
  tx_ref             text unique,
  checkout_id        uuid,
  user_id            uuid,
  vendor_id          uuid,
  ref                text,
  customer_paid_kobo bigint not null default 0,
  partner_kobo       bigint not null default 0,
  commission_kobo    bigint not null default 0,
  fees_kobo          bigint not null default 0,     -- delivery / pickup, service, express
  discount_kobo      bigint not null default 0,     -- promo discounts Hemera paid for
  amount_kobo        bigint not null default 0,     -- what Hemera keeps
  earned_at          timestamptz not null default now(),
  created_at         timestamptz not null default now()
);
create index if not exists platform_earnings_earned_idx on public.platform_earnings (earned_at desc);
create index if not exists platform_earnings_source_idx on public.platform_earnings (source);

alter table public.platform_earnings enable row level security;   -- admin dashboard (server) only
revoke all on public.platform_earnings from anon, authenticated;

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

create or replace function public.orders_record_earning()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_final int;
begin
  if new.order_type not in ('echop', 'ewash') then return new; end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  v_final := case when new.order_type = 'ewash' then 7 else 6 end;
  begin
    if public.hemera_status_rank(new.order_type, new.status) = v_final then
      perform public.hemera_record_earning(new.id, now());
    elsif tg_op = 'UPDATE' then
      delete from public.platform_earnings where order_id = new.id;   -- cancelled, refunded or moved back
    end if;
  exception when others then
    raise warning 'earning not recorded for %: %', new.id, sqlerrm;   -- never block the status change
  end;
  return new;
end;
$$;

drop trigger if exists orders_record_earning_trg on public.orders;
create trigger orders_record_earning_trg
  after insert or update of status on public.orders
  for each row execute function public.orders_record_earning();

-- Subscription payments are all Hemera's.
create or replace function public.wallet_tx_record_earning()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'success' and new.type = 'credit' and new.purpose = 'subscription'
     and coalesce(new.amount_kobo, 0) > 0 and new.tx_ref is not null then
    begin
      insert into public.platform_earnings
        (source, tx_ref, user_id, ref, customer_paid_kobo, fees_kobo, amount_kobo, earned_at)
      values ('subscription', new.tx_ref, new.user_id, new.tx_ref, new.amount_kobo, new.amount_kobo, new.amount_kobo, now())
      on conflict (tx_ref) do nothing;
    exception when others then
      raise warning 'subscription earning not recorded for %: %', new.tx_ref, sqlerrm;
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists wallet_tx_record_earning_trg on public.wallet_transactions;
create trigger wallet_tx_record_earning_trg
  after insert or update on public.wallet_transactions
  for each row execute function public.wallet_tx_record_earning();

-- Summary for the admin Earnings page (called by the dashboard server only).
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
grant execute on function public.hemera_earnings_summary(timestamptz, timestamptz) to service_role;   -- admin dashboard server
grant select on public.platform_earnings to service_role;

-- Record everything already delivered and every subscription already paid.
select public.hemera_record_earning(o.id)
  from public.orders o
 where o.order_type in ('echop', 'ewash')
   and public.hemera_status_rank(o.order_type, o.status) = (case when o.order_type = 'ewash' then 7 else 6 end);

insert into public.platform_earnings (source, tx_ref, user_id, ref, customer_paid_kobo, fees_kobo, amount_kobo, earned_at)
select 'subscription', w.tx_ref, w.user_id, w.tx_ref, w.amount_kobo, w.amount_kobo, w.amount_kobo,
       coalesce(nullif(to_jsonb(w)->>'created_at', '')::timestamptz, now())
  from public.wallet_transactions w
 where w.status = 'success' and w.type = 'credit' and w.purpose = 'subscription'
   and coalesce(w.amount_kobo, 0) > 0 and w.tx_ref is not null
on conflict (tx_ref) do nothing;

-- Let the app see the new tables and functions right away.
notify pgrst, 'reload schema';

select 'Hemera push + earnings update finished' as result, public.hemera_earnings_summary() -> 'balance_kobo' as hemera_wallet_kobo;
