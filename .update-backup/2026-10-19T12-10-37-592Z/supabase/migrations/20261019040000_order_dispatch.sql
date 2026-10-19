-- =============================================================================
-- Order dispatch: timers, consolidated notifications, automatic refunds,
-- the admin dispatch queue, and E-Wash requests by area.
--
-- Run after 20261019030000_echop_status_flow.sql. Safe to run more than once.
-- Only orders created AFTER this file is first run get timers, so older orders
-- are never timed out or refunded by it.
--
-- E-CHOP (each restaurant's part is its own order; a "checkout" groups them)
--   Restaurant: New → Accepted → Preparing → Ready → Handed to rider (then locked).
--   • 5 min without accepting: reminder to the restaurant; one "hang tight" message
--     to the customer for the whole checkout.
--   • 12 min without accepting: status timed_out, the customer's money for that part
--     goes back to their Hemera wallet, customer + admin are told.
--   • Restaurant rejects: same refund.
--   • Preparing longer than 40 min: admin alert.
--   • Customer gets ONE message per milestone, not one per restaurant:
--     order confirmed · all kitchens accepted · first X% ready · all ready ·
--     all handed to the rider.
--   • Admin alerts: dispatch can begin (first X% ready), READY FOR DISPATCH (all ready),
--     timeouts, late kitchens, refunds that failed.
--   All minutes / the % are on the admin Pricing page.
--
-- E-WASH
--   • New requests are only shown to laundries in the customer's state and LGA
--     (laundries without a state/LGA on their profile, and requests without one,
--     still see/are seen by everyone, as before). First to accept takes it.
--   • Laundry: Accept → (Hemera rider picks up and brings it: admin sets
--     "Picked up" and "Received at laundry") → Processing → Ready.
--     Hemera then delivers it back (admin: Out for delivery, Delivered).
--
-- NEEDS: pg_net (already used by the partner emails) and pg_cron (turned on below;
-- if your project can't, enable "pg_cron" under Database → Extensions and run again).
-- =============================================================================

-------------------------------------------------------------------------------
-- 0) Settings (admin Pricing page)
-------------------------------------------------------------------------------
do $$
declare k text; v text;
begin
  for k, v in select * from (values
    ('echop_accept_minutes', '12'),
    ('echop_accept_reminder_minutes', '5'),
    ('echop_prep_minutes', '40'),
    ('echop_ready_milestone_percent', '40')
  ) as t(k, v) loop
    begin
      insert into public.pricing_settings (key, value) values (k, v);
    exception when unique_violation then null;
              when others then raise notice 'Could not add % to pricing_settings: %', k, sqlerrm;
    end;
  end loop;
end $$;

create table if not exists public.hemera_migration_marks (key text primary key, done_at timestamptz default now());
alter table public.hemera_migration_marks enable row level security;
insert into public.hemera_migration_marks (key) values ('dispatch_since') on conflict (key) do nothing;

create or replace function public.hemera_dispatch_since()
returns timestamptz language sql stable security definer set search_path = public as $$
  select done_at from public.hemera_migration_marks where key = 'dispatch_since';
$$;

-------------------------------------------------------------------------------
-- 1) New columns
-------------------------------------------------------------------------------
alter table public.orders add column if not exists accepted_at        timestamptz;
alter table public.orders add column if not exists preparing_at       timestamptz;
alter table public.orders add column if not exists ready_at           timestamptz;
alter table public.orders add column if not exists handed_over_at     timestamptz;
alter table public.orders add column if not exists timed_out_at       timestamptz;
alter table public.orders add column if not exists reminder_sent_at   timestamptz;
alter table public.orders add column if not exists prep_alert_sent_at timestamptz;
alter table public.orders add column if not exists refund_status      text;      -- done | failed
alter table public.orders add column if not exists refunded_kobo      bigint;
alter table public.orders add column if not exists refund_error       text;

alter table public.checkouts add column if not exists stage text not null default 'placed';
alter table public.checkouts add column if not exists all_ready_at  timestamptz;
alter table public.checkouts add column if not exists all_handed_at timestamptz;

-- Every customer / partner / admin message, once per milestone (dedupe_key), with
-- when it was sent and how — for troubleshooting and for the admin alerts list.
create table if not exists public.order_notifications (
  id           uuid primary key default gen_random_uuid(),
  dedupe_key   text not null unique,
  audience     text not null check (audience in ('customer', 'partner', 'admin')),
  kind         text not null,
  priority     text not null default 'normal',
  title        text,
  body         text,
  data         jsonb not null default '{}'::jsonb,
  user_id      uuid,
  vendor_id    uuid,
  checkout_id  uuid,
  order_id     uuid,
  push_status  text,
  created_at   timestamptz not null default now(),
  sent_at      timestamptz,
  seen_at      timestamptz
);
create index if not exists order_notifications_admin_idx on public.order_notifications (audience, created_at desc);
alter table public.order_notifications enable row level security;   -- admin backend only (service role)

-------------------------------------------------------------------------------
-- 2) Status helpers
-------------------------------------------------------------------------------
create or replace function public.hemera_status_dead(p_status text)
returns boolean language sql immutable as $$
  select lower(coalesce(p_status, '')) in
    ('cancelled', 'canceled', 'cancel', 'rejected', 'refunded', 'failed', 'timed_out', 'cancelled_by_vendor');
$$;

-- How far along an order is (-1 = cancelled/rejected/timed out).
create or replace function public.hemera_status_rank(p_type text, p_status text)
returns int language sql immutable as $$
  select case
    when public.hemera_status_dead(p_status) then -1
    when p_type = 'echop' then case lower(coalesce(p_status, ''))
      when 'accepted' then 1 when 'confirmed' then 1 when 'approved' then 1
      when 'preparing' then 2 when 'processing' then 2
      when 'ready' then 3
      when 'picked-up' then 4 when 'picked_up' then 4 when 'handed_over' then 4
      when 'out-for-delivery' then 5 when 'out_for_delivery' then 5
      when 'delivered' then 6 when 'completed' then 6
      else 0 end
    else case lower(coalesce(p_status, ''))
      when 'accepted' then 1 when 'confirmed' then 1 when 'approved' then 1
      when 'picked-up' then 2 when 'picked_up' then 2 when 'pickup-received' then 2
      when 'at_laundry' then 3
      when 'processing' then 4
      when 'ready' then 5 when 'ready-for-dispatch' then 5
      when 'out-for-delivery' then 6 when 'out_for_delivery' then 6
      when 'delivered' then 7 when 'completed' then 7
      else 0 end
  end;
$$;

-------------------------------------------------------------------------------
-- 3) Sending a message (customer in-app + push, partner in-app, admin alert)
-------------------------------------------------------------------------------
create or replace function public.hemera_notify(
  p_key text, p_audience text, p_kind text, p_title text, p_body text,
  p_user uuid default null, p_vendor uuid default null,
  p_checkout uuid default null, p_order uuid default null,
  p_priority text default 'normal', p_data jsonb default '{}'::jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id     uuid;
  v_status text := 'saved';
  v_tok    text;
  v_n      int := 0;
begin
  insert into public.order_notifications
    (dedupe_key, audience, kind, priority, title, body, data, user_id, vendor_id, checkout_id, order_id)
  values (p_key, p_audience, p_kind, p_priority, p_title, p_body, coalesce(p_data, '{}'::jsonb),
          p_user, p_vendor, p_checkout, p_order)
  on conflict (dedupe_key) do nothing
  returning id into v_id;
  if v_id is null then return false; end if;      -- already sent once

  if p_audience = 'customer' and p_user is not null then
    -- In-app notification (the Notifications screen).
    begin
      insert into public.notifications (user_id, category, title, body, data)
      values (p_user, 'order_updates', p_title, p_body, coalesce(p_data, '{}'::jsonb));
    exception when others then
      v_status := 'in_app_failed: ' || left(sqlerrm, 120);
    end;

    -- Push. If the project already sends a push for every new notification (a trigger
    -- on public.notifications), leave it to that; otherwise send it straight to Expo.
    begin
      if exists (select 1 from pg_trigger t where t.tgrelid = 'public.notifications'::regclass and not t.tgisinternal) then
        v_status := v_status || '; push_by_app_trigger';
      elsif exists (select 1 from public.notification_settings s where s.user_id = p_user and s.push_enabled = false) then
        v_status := v_status || '; push_off';
      else
        for v_tok in select expo_push_token from public.notification_push_tokens where user_id = p_user loop
          perform net.http_post(
            url     := 'https://exp.host/--/api/v2/push/send',
            body    := jsonb_build_object('to', v_tok, 'title', p_title, 'body', p_body,
                                          'sound', 'default', 'channelId', 'default',
                                          'data', coalesce(p_data, '{}'::jsonb)),
            headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json')
          );
          v_n := v_n + 1;
        end loop;
        v_status := v_status || case when v_n = 0 then '; no_device' else '; push_sent_' || v_n end;
      end if;
    exception when others then
      v_status := v_status || '; push_failed: ' || left(sqlerrm, 120);
    end;

  elsif p_audience = 'partner' and p_vendor is not null then
    begin
      insert into public.vendor_notifications (vendor_id, kind, title, body)
      values (p_vendor, 'order', p_title, p_body);
    exception when others then
      v_status := 'in_app_failed: ' || left(sqlerrm, 120);
    end;
  end if;

  update public.order_notifications set sent_at = now(), push_status = v_status where id = v_id;
  return true;
end;
$$;

revoke execute on function public.hemera_notify(text, text, text, text, text, uuid, uuid, uuid, uuid, text, jsonb)
  from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 4) Automatic refund to the customer's Hemera wallet (E-Chop)
-------------------------------------------------------------------------------
create or replace function public.hemera_refund_order(p_order uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  o         record;
  v_amount  bigint;
  v_before  bigint;
  v_after   bigint;
  v_ref     text;
  v_items   text;
  v_others  int;
begin
  select * into o from public.orders where id = p_order for update;
  if not found or o.order_type <> 'echop' or o.refund_status = 'done' then return; end if;
  if coalesce(o.metadata->>'payment_method', 'transfer') <> 'transfer' then return; end if;

  -- The customer's share for this restaurant (food + its delivery + share of fees);
  -- older single-restaurant orders: the whole order.
  v_amount := case when o.metadata ? 'checkout_ref' and o.metadata->>'total' is not null
                   then round((o.metadata->>'total')::numeric * 100)
                   else o.total_kobo end;
  if coalesce(v_amount, 0) <= 0 then return; end if;

  v_ref   := coalesce(o.metadata->>'ref', left(o.id::text, 8));
  v_items := coalesce((select string_agg(coalesce(l->>'name', 'Item'), ', ')
                         from jsonb_array_elements(coalesce(o.metadata->'lines', '[]'::jsonb)) l), 'Your item');

  begin
    select balance_kobo into v_before from public.wallets where user_id = o.user_id for update;
    if not found then
      insert into public.wallets (user_id, balance_kobo) values (o.user_id, 0);
      v_before := 0;
    end if;

    begin
      insert into public.wallet_transactions (user_id, tx_ref, title, amount_kobo, status, purpose, type)
      values (o.user_id, 'ORDER-REFUND-' || v_ref, 'Refund: order #' || v_ref, v_amount, 'success', 'refund', 'credit');
    exception when check_violation then
      insert into public.wallet_transactions (user_id, tx_ref, title, amount_kobo, status, type)
      values (o.user_id, 'ORDER-REFUND-' || v_ref, 'Refund: order #' || v_ref, v_amount, 'success', 'credit');
    end;

    -- If the project already credits the wallet when a credit is recorded, don't add it twice.
    select balance_kobo into v_after from public.wallets where user_id = o.user_id;
    if coalesce(v_after, 0) < coalesce(v_before, 0) + v_amount then
      update public.wallets set balance_kobo = coalesce(balance_kobo, 0) + v_amount where user_id = o.user_id;
    end if;

    update public.orders set refund_status = 'done', refunded_kobo = v_amount, refund_error = null where id = o.id;
  exception when others then
    update public.orders set refund_status = 'failed', refund_error = left(sqlerrm, 300) where id = o.id;
    perform public.hemera_notify('refund_failed:' || o.id, 'admin', 'refund_failed',
      'Refund failed: #' || v_ref,
      'Could not refund ₦' || to_char(v_amount / 100.0, 'FM999,999,990') || ' to the customer''s wallet: ' || left(sqlerrm, 200),
      o.user_id, o.vendor_id, o.checkout_id, o.id, 'high');
    return;
  end;

  select count(*) into v_others from public.orders x
   where o.checkout_id is not null and x.checkout_id = o.checkout_id and x.id <> o.id
     and not public.hemera_status_dead(x.status);

  perform public.hemera_notify('refund:' || o.id, 'customer', 'refund',
    case when p_reason = 'timed_out' then 'Item unavailable — refunded' else 'Refunded to your wallet' end,
    v_items || case when p_reason in ('timed_out', 'rejected') then ' was unavailable and has been' else ' has been' end
      || ' automatically refunded to your Hemera wallet (₦' || to_char(v_amount / 100.0, 'FM999,999,990') || ').'
      || case when v_others > 0 then ' The rest of your order is being processed.' else ' You can use it for your next order or withdraw it.' end,
    o.user_id, null, o.checkout_id, o.id, 'normal',
    jsonb_build_object('order_id', o.id, 'ref', v_ref));
end;
$$;

revoke execute on function public.hemera_refund_order(uuid, text) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 5) Checkout milestones (one message per milestone for the whole checkout)
-------------------------------------------------------------------------------
create or replace function public.hemera_checkout_progress(p_checkout uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c          record;
  v_active   int;
  v_accepted int;
  v_ready    int;
  v_handed   int;
  v_done     int;
  v_pct      numeric;
  v_first    int;
  v_stage    text;
  v_ref      text;
  v_uid      uuid;
begin
  select * into c from public.checkouts where id = p_checkout for update;   -- one at a time per checkout
  if not found then return; end if;
  v_ref := c.ref; v_uid := c.user_id;

  select count(*) filter (where r >= 0),
         count(*) filter (where r >= 1),
         count(*) filter (where r >= 3),
         count(*) filter (where r >= 4),
         count(*) filter (where r >= 6)
    into v_active, v_accepted, v_ready, v_handed, v_done
  from (select public.hemera_status_rank('echop', status) r from public.orders where checkout_id = p_checkout) s;

  if v_active = 0 then
    update public.checkouts set stage = 'cancelled' where id = p_checkout;
    return;
  end if;

  -- All kitchens accepted
  if v_accepted = v_active then
    perform public.hemera_notify('checkout:' || p_checkout || ':all_accepted', 'customer', 'all_accepted',
      'Order accepted',
      case when v_active > 1 then 'All kitchens have accepted your order! Your meals are now being prepared.'
           else 'The kitchen has accepted your order! Your meal is now being prepared.' end,
      v_uid, null, p_checkout, null, 'normal', jsonb_build_object('checkout_ref', v_ref));
  end if;

  -- First ready milestone (only when there are 3+ restaurants; with fewer, "all ready" is next)
  v_pct   := greatest(least(public.hemera_pricing('echop_ready_milestone_percent', 40), 100), 1);
  v_first := greatest(1, ceil(v_active * v_pct / 100.0)::int);
  if v_active >= 3 and v_ready >= v_first and v_ready < v_active then
    perform public.hemera_notify('checkout:' || p_checkout || ':first_ready', 'customer', 'first_ready',
      'Your food is getting ready',
      v_ready || ' of your ' || v_active || ' orders are ready! The remaining kitchens are finishing up.',
      v_uid, null, p_checkout, null, 'normal', jsonb_build_object('checkout_ref', v_ref));
    perform public.hemera_notify('checkout:' || p_checkout || ':admin_first_ready', 'admin', 'dispatch_can_begin',
      'Dispatch can begin: #' || v_ref,
      v_ready || ' of ' || v_active || ' restaurants are ready. Plan the pickup route.',
      v_uid, null, p_checkout, null, 'normal');
  end if;

  -- All ready → READY FOR DISPATCH
  if v_ready = v_active then
    update public.checkouts set all_ready_at = coalesce(all_ready_at, now()) where id = p_checkout;
    perform public.hemera_notify('checkout:' || p_checkout || ':all_ready', 'customer', 'all_ready',
      'Ready for pickup',
      case when v_active > 1 then 'All your items are freshly prepared and ready for pickup!'
           else 'Your food is freshly prepared and ready for pickup!' end,
      v_uid, null, p_checkout, null, 'normal', jsonb_build_object('checkout_ref', v_ref));
    perform public.hemera_notify('checkout:' || p_checkout || ':admin_all_ready', 'admin', 'ready_for_dispatch',
      'READY FOR DISPATCH: #' || v_ref,
      'All ' || v_active || ' restaurant' || case when v_active = 1 then '' else 's' end || ' are ready. Send the rider.',
      v_uid, null, p_checkout, null, 'high');
  end if;

  -- All handed to the rider
  if v_handed = v_active then
    update public.checkouts set all_handed_at = coalesce(all_handed_at, now()) where id = p_checkout;
    perform public.hemera_notify('checkout:' || p_checkout || ':all_handed', 'customer', 'all_handed_over',
      'On the way',
      case when v_active > 1 then 'All your items have been collected by the driver and are on their way!'
           else 'Your food has been collected by the driver and is on its way!' end,
      v_uid, null, p_checkout, null, 'normal', jsonb_build_object('checkout_ref', v_ref));
  end if;

  v_stage := case
    when v_done = v_active then 'delivered'
    when v_handed = v_active then 'handed_over'
    when v_ready = v_active then 'ready_for_dispatch'
    when v_ready > 0 then 'partly_ready'
    when v_accepted = v_active then 'preparing'
    when v_accepted > 0 then 'accepting'
    else 'placed' end;
  update public.checkouts set stage = v_stage where id = p_checkout and stage is distinct from v_stage;
end;
$$;

revoke execute on function public.hemera_checkout_progress(uuid) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 6) What partners may set (replaces the guard from 20261019030000)
-------------------------------------------------------------------------------
create or replace function public.orders_partner_status_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old  text := lower(coalesce(old.status, ''));
  v_new  text := lower(coalesce(new.status, ''));
  r_old  int  := public.hemera_status_rank(old.order_type, old.status);
  r_new  int  := public.hemera_status_rank(old.order_type, new.status);
  v_kill boolean := v_new in ('cancelled', 'rejected', 'cancelled_by_vendor');
begin
  if new.status is not distinct from old.status then return new; end if;
  if public.hemera_is_privileged() then return new; end if;        -- admin dashboard / server / timers
  if old.order_type not in ('echop', 'ewash') then return new; end if;
  if not exists (select 1 from public.vendors v where v.id = old.vendor_id and v.user_id = auth.uid()) then
    return new;                                                     -- only limits the partner that owns it
  end if;

  if v_old = 'timed_out' then
    raise exception 'timed_out: This order timed out because it was not accepted in time. The customer has been refunded.';
  end if;

  if old.order_type = 'echop' then
    -- New → Accepted → Preparing → Ready → Handed to rider. Reject before preparing.
    if r_old between 0 and 2 and v_new in ('accepted', 'preparing', 'ready') and r_new > r_old then return new; end if;
    if r_old = 3 and v_new in ('picked-up', 'handed_over') then return new; end if;
    if v_kill and r_old between 0 and 1 then return new; end if;
    if r_old >= 4 or r_old = -1 then
      raise exception 'handled_by_hemera: This order is with Hemera now. Hemera will update it until it is delivered.';
    end if;
    raise exception 'not_allowed: Restaurants can mark an order Accepted, Preparing, Ready or Handed to rider.';
  end if;

  -- E-Wash: Accept → (Hemera picks up and brings it to you) → Processing → Ready.
  if r_old = 1 and v_new in ('scheduled', 'broadcast', 'pending', 'placed') then return new; end if;   -- give it back
  if v_kill and r_old between 0 and 1 then return new; end if;
  if r_old between 2 and 4 and v_new in ('processing', 'ready') and r_new > r_old then return new; end if;
  if r_old >= 5 or r_old = -1 then
    raise exception 'handled_by_hemera: This order is with Hemera now. Hemera will deliver it back and update it.';
  end if;
  if r_old = 1 then
    raise exception 'waiting_for_rider: Hemera''s rider is collecting the laundry. You can start once it reaches you.';
  end if;
  raise exception 'not_allowed: Laundries can mark an order Processing or Ready. Hemera handles pickup and delivery.';
end;
$$;

drop trigger if exists orders_partner_status_guard_trg on public.orders;
create trigger orders_partner_status_guard_trg
  before update of status on public.orders
  for each row execute function public.orders_partner_status_guard();

-------------------------------------------------------------------------------
-- 7) Status times, refunds and milestones on every status change
-------------------------------------------------------------------------------
create or replace function public.orders_status_times()
returns trigger
language plpgsql
as $$
declare r int;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  r := public.hemera_status_rank(new.order_type, new.status);
  if r >= 1 then new.accepted_at := coalesce(new.accepted_at, now()); end if;
  if new.order_type = 'echop' then
    if r >= 2 then new.preparing_at   := coalesce(new.preparing_at, now()); end if;
    if r >= 3 then new.ready_at       := coalesce(new.ready_at, now()); end if;
    if r >= 4 then new.handed_over_at := coalesce(new.handed_over_at, now()); end if;
  else
    if r >= 4 then new.preparing_at   := coalesce(new.preparing_at, now()); end if;   -- processing
    if r >= 5 then new.ready_at       := coalesce(new.ready_at, now()); end if;
  end if;
  if lower(coalesce(new.status, '')) = 'timed_out' then new.timed_out_at := coalesce(new.timed_out_at, now()); end if;
  return new;
end;
$$;

drop trigger if exists orders_status_times_trg on public.orders;
create trigger orders_status_times_trg
  before insert or update of status on public.orders
  for each row execute function public.orders_status_times();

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
    if new.order_type = 'echop' and public.hemera_status_dead(new.status) and not public.hemera_status_dead(old.status) then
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

drop trigger if exists orders_status_after_trg on public.orders;
create trigger orders_status_after_trg
  after update of status on public.orders
  for each row execute function public.orders_status_after();

-------------------------------------------------------------------------------
-- 8) E-Wash: requests by state and LGA
-------------------------------------------------------------------------------
-- Fill the request's state/LGA from the customer's saved address when the app didn't send it.
create or replace function public.orders_fill_area()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare a record;
begin
  if new.order_type <> 'ewash' or coalesce(new.metadata->>'state', '') <> '' then return new; end if;
  begin
    select ad.state, ad.lga into a
      from public.addresses ad
     where ad.user_id = new.user_id and coalesce(ad.state, '') <> ''
     order by (trim(coalesce(ad.line, '')) <> '' and position(lower(trim(ad.line)) in lower(coalesce(new.metadata->>'address', ''))) > 0) desc,
              ad.is_default desc nulls last, ad.created_at desc
     limit 1;
    if found then
      new.metadata := coalesce(new.metadata, '{}'::jsonb) || jsonb_build_object('state', a.state, 'lga', a.lga);
    end if;
  exception when others then null;
  end;
  return new;
end;
$$;

drop trigger if exists orders_fill_area_trg on public.orders;
create trigger orders_fill_area_trg
  before insert on public.orders
  for each row execute function public.orders_fill_area();

create or replace function public.hemera_norm(p text)
returns text language sql immutable as $$
  select nullif(regexp_replace(lower(trim(coalesce(p, ''))), '\s+(local government area|lga|state)$', ''), '');
$$;

-- Can this laundry see this (unclaimed) request? Same state and LGA.
create or replace function public.hemera_laundry_matches(p_vendor_state text, p_vendor_lga text, p_meta jsonb)
returns boolean language sql immutable as $$
  select case
    when public.hemera_norm(p_meta->>'state') is null or public.hemera_norm(p_vendor_state) is null then true
    when public.hemera_norm(p_meta->>'state') <> public.hemera_norm(p_vendor_state) then false
    when public.hemera_norm(p_meta->>'lga') is null or public.hemera_norm(p_vendor_lga) is null then true
    else public.hemera_norm(p_meta->>'lga') = public.hemera_norm(p_vendor_lga)
  end;
$$;

create or replace function public.hemera_ewash_offer_visible(p_type text, p_vendor uuid, p_user uuid, p_meta jsonb)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_type is distinct from 'ewash' or p_vendor is not null or p_user = auth.uid() then true
    else not exists (
      select 1 from public.vendors v
       where v.user_id = auth.uid()
         and lower(coalesce(v.category, '')) like '%wash%'
         and not public.hemera_laundry_matches(v.state, v.lga, p_meta)
    )
  end;
$$;

drop policy if exists "Laundries see requests in their area" on public.orders;
create policy "Laundries see requests in their area"
  on public.orders as restrictive for select to authenticated
  using (public.hemera_ewash_offer_visible(order_type, vendor_id, user_id, metadata));

-------------------------------------------------------------------------------
-- 9) New orders: tell the restaurant / the laundries in the area
-------------------------------------------------------------------------------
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
    if new.order_type = 'echop' and new.vendor_id is not null then
      perform public.hemera_notify('new_order:' || new.id, 'partner', 'new_order',
        'New order #' || v_ref,
        'Accept it within ' || public.hemera_pricing('echop_accept_minutes', 12)::int || ' minutes or it will be cancelled.',
        null, new.vendor_id, new.checkout_id, new.id);
    elsif new.order_type = 'ewash' and new.vendor_id is null then
      for v in
        select id from public.vendors
         where lower(coalesce(category, '')) like '%wash%' and status = 'active'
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

drop trigger if exists orders_new_order_notify_trg on public.orders;
create trigger orders_new_order_notify_trg
  after insert on public.orders
  for each row execute function public.orders_new_order_notify();

-------------------------------------------------------------------------------
-- 10) Payment confirmed → one push + one email to the customer
-------------------------------------------------------------------------------
create or replace function public.pending_orders_confirmed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref      text := coalesce(new.metadata->>'ref', new.tx_ref);
  v_checkout uuid;
  v_email    text;
  v_name     text;
begin
  if new.status <> 'created' or old.status = 'created' then return new; end if;
  begin
    select id into v_checkout from public.checkouts where tx_ref = new.tx_ref;

    perform public.hemera_notify('confirmed:' || new.tx_ref, 'customer', 'confirmed',
      case when new.order_type = 'echop' then 'Order confirmed' else 'Pickup booked' end,
      case when new.order_type = 'echop'
        then 'Order #' || v_ref || ' confirmed! We''ve sent your order to the kitchens.'
        else 'Pickup #' || v_ref || ' confirmed! We''re sending it to a laundry partner near you.' end,
      new.user_id, null, v_checkout, null, 'normal', jsonb_build_object('ref', v_ref));

    select u.email, coalesce(p.full_name, u.raw_user_meta_data->>'full_name')
      into v_email, v_name
      from auth.users u left join public.profiles p on p.id = u.id
     where u.id = new.user_id;

    if v_email is not null then
      perform net.http_post(
        url     := 'https://hjekdbhjhndvoeuaermd.supabase.co/functions/v1/order-email',
        body    := jsonb_build_object(
                     'kind', 'order_confirmed', 'service', new.order_type, 'email', v_email, 'name', v_name,
                     'ref', v_ref, 'total_kobo', new.amount_kobo,
                     'lines', coalesce(new.metadata->'lines', '[]'::jsonb),
                     'address', new.metadata->>'address', 'slot', coalesce(new.metadata->>'slot', new.metadata->>'pickup_date')),
        headers := jsonb_build_object('Content-Type', 'application/json',
                     'x-webhook-secret', 'a3beb467ebd291059374783d16bc734246f9819938fa0785efc31e7c149d2928')
      );
    end if;
  exception when others then
    raise warning 'order confirmation message failed for %: %', new.tx_ref, sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists pending_orders_confirmed_trg on public.pending_orders;
create trigger pending_orders_confirmed_trg
  after update of status on public.pending_orders
  for each row execute function public.pending_orders_confirmed();

-------------------------------------------------------------------------------
-- 11) Timers (every minute): reminders, timeouts, late kitchens
-------------------------------------------------------------------------------
create or replace function public.hemera_order_timers()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_since    timestamptz := coalesce(public.hemera_dispatch_since(), now());
  v_accept   numeric := public.hemera_pricing('echop_accept_minutes', 12);
  v_remind   numeric := public.hemera_pricing('echop_accept_reminder_minutes', 5);
  v_prep     numeric := public.hemera_pricing('echop_prep_minutes', 40);
  o          record;
  n          int := 0;
begin
  -- 12-minute timeout
  for o in
    select id from public.orders
     where order_type = 'echop' and vendor_id is not null and created_at >= v_since
       and public.hemera_status_rank('echop', status) = 0
       and created_at < now() - make_interval(secs => v_accept * 60)
  loop
    update public.orders set status = 'timed_out' where id = o.id and public.hemera_status_rank('echop', status) = 0;
    n := n + 1;
  end loop;

  -- 5-minute reminder (restaurant) + one "hang tight" for the customer's checkout
  for o in
    select id, vendor_id, checkout_id, user_id, metadata, created_at from public.orders
     where order_type = 'echop' and vendor_id is not null and created_at >= v_since
       and reminder_sent_at is null
       and public.hemera_status_rank('echop', status) = 0
       and created_at < now() - make_interval(secs => v_remind * 60)
  loop
    update public.orders set reminder_sent_at = now() where id = o.id;
    perform public.hemera_notify('remind:' || o.id, 'partner', 'accept_reminder',
      'Reminder: order #' || coalesce(o.metadata->>'ref', left(o.id::text, 8)) || ' is waiting',
      'Accept it in the next ' || greatest(1, ceil(v_accept - extract(epoch from now() - o.created_at) / 60))::int
        || ' minutes or it will be cancelled.',
      null, o.vendor_id, o.checkout_id, o.id, 'high');
    if o.checkout_id is not null then
      perform public.hemera_notify('checkout:' || o.checkout_id || ':reassure', 'customer', 'reassure',
        'Confirming your order',
        'We''re confirming your remaining items with the kitchens. Please hang tight!',
        o.user_id, null, o.checkout_id, null);
    end if;
    n := n + 1;
  end loop;

  -- Late kitchens (from when preparing started, or from acceptance)
  for o in
    select id, vendor_id, checkout_id, user_id, metadata from public.orders
     where order_type = 'echop' and created_at >= v_since
       and prep_alert_sent_at is null
       and public.hemera_status_rank('echop', status) in (1, 2)
       and coalesce(preparing_at, accepted_at) < now() - make_interval(secs => v_prep * 60)
  loop
    update public.orders set prep_alert_sent_at = now() where id = o.id;
    perform public.hemera_notify('prep_late:' || o.id, 'admin', 'prep_late',
      'Kitchen running late: #' || coalesce(o.metadata->>'ref', left(o.id::text, 8)),
      coalesce(o.metadata->>'store_name', 'A restaurant') || ' has been preparing for over ' || v_prep::int || ' minutes.',
      o.user_id, o.vendor_id, o.checkout_id, o.id, 'high');
    n := n + 1;
  end loop;

  return n;
end;
$$;

revoke execute on function public.hemera_order_timers() from public, anon, authenticated;

do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron is not available here: enable it under Database → Extensions, then run this file again. (%)', sqlerrm;
  end;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'hemera-order-timers';
    perform cron.schedule('hemera-order-timers', '* * * * *', 'select public.hemera_order_timers()');
  end if;
end $$;
