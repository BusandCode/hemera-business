-- =============================================================================
-- Order steps partners can set, and the hand-over to Hemera at "Ready"
--
-- E-Chop (restaurants): Accepted → Preparing → Ready.
-- E-Wash (laundries):   Accepted → Picked up → Processing → Ready.
-- From Ready, Hemera takes over: only the admin dashboard (or the server) can set
-- Picked up by rider / Out for delivery / Delivered, or change anything after Ready.
--
-- Also renames older E-Chop orders that used the laundry step "processing"
-- (it meant "being prepared") to "preparing".
--
-- Run after 20261019020000_multi_restaurant_checkout.sql. Safe to run more than once.
-- =============================================================================

create or replace function public.orders_partner_status_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old   text := lower(coalesce(old.status, ''));
  v_new   text := lower(coalesce(new.status, ''));
  v_fresh text[] := array['placed', 'received', 'pending', 'new', 'scheduled', 'broadcast'];
  v_acc   text[] := array['accepted', 'confirmed', 'approved'];
  v_held  text[];   -- statuses the partner still controls
  v_next  text[];   -- statuses the partner may set
begin
  if new.status is not distinct from old.status then return new; end if;
  if public.hemera_is_privileged() then return new; end if;        -- admin dashboard / server
  if old.order_type not in ('echop', 'ewash') then return new; end if;

  -- Only limits the partner that owns the order (taking a new E-Wash order goes through
  -- accept_ewash_order, which starts from an order nobody owns yet).
  if not exists (
    select 1 from public.vendors v where v.id = old.vendor_id and v.user_id = auth.uid()
  ) then
    return new;
  end if;

  if old.order_type = 'echop' then
    v_held := v_fresh || v_acc || array['preparing', 'processing'];
    v_next := array['accepted', 'preparing', 'ready'];
  else
    v_held := v_fresh || v_acc || array['picked-up', 'picked_up', 'pickup-received', 'processing'];
    v_next := array['accepted', 'picked-up', 'processing', 'ready'];
  end if;

  if not (v_old = any (v_held)) then
    raise exception 'handled_by_hemera: This order is with Hemera now. Hemera will update it until it is delivered.';
  end if;

  if v_new = any (v_next) then return new; end if;

  -- E-Wash: giving back an order you accepted (it goes to the other laundries again).
  if old.order_type = 'ewash' and v_old = any (v_acc) and v_new = any (v_fresh) then return new; end if;

  -- Turning an order down before work starts.
  if v_new in ('cancelled', 'rejected', 'cancelled_by_vendor') and v_old = any (v_fresh || v_acc) then
    return new;
  end if;

  raise exception 'not_allowed: %',
    case when old.order_type = 'echop'
      then 'Restaurants can mark an order Accepted, Preparing or Ready. Hemera updates it after that.'
      else 'Laundries can mark an order Accepted, Picked up, Processing or Ready. Hemera updates it after that.'
    end;
end;
$$;

drop trigger if exists orders_partner_status_guard_trg on public.orders;
create trigger orders_partner_status_guard_trg
  before update of status on public.orders
  for each row execute function public.orders_partner_status_guard();

-- Older E-Chop orders: the laundry step "processing" meant "being prepared".
update public.orders
   set status = 'preparing'
 where order_type = 'echop'
   and lower(coalesce(status, '')) = 'processing';
