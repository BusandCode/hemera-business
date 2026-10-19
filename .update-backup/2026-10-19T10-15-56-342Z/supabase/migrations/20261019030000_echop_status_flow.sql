-- =============================================================================
-- E-Chop order steps
--
-- Restaurants set: Accepted → Preparing → Ready. From Ready, Hemera takes over:
-- only the admin dashboard (or the server) can set Picked up, Out for delivery,
-- Delivered, or change anything after Ready. E-Wash is not affected.
--
-- Also updates older E-Chop orders that used the laundry steps:
--   "processing" (being prepared) → "preparing".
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
  v_old text := lower(coalesce(old.status, ''));
  v_new text := lower(coalesce(new.status, ''));
begin
  if new.status is not distinct from old.status then return new; end if;
  if public.hemera_is_privileged() then return new; end if;        -- admin dashboard / server
  if old.order_type is distinct from 'echop' then return new; end if;

  -- Only limits the restaurant that owns the order.
  if not exists (
    select 1 from public.vendors v where v.id = old.vendor_id and v.user_id = auth.uid()
  ) then
    return new;
  end if;

  if v_old not in ('placed', 'received', 'pending', 'new', 'accepted', 'confirmed', 'approved', 'preparing', 'processing') then
    raise exception 'handled_by_hemera: This order is with Hemera now. Hemera will update it until it is delivered.';
  end if;

  if v_new in ('accepted', 'preparing', 'ready') then return new; end if;

  -- A restaurant can turn down an order before it starts preparing it.
  if v_new in ('cancelled', 'rejected', 'cancelled_by_vendor')
     and v_old in ('placed', 'received', 'pending', 'new', 'accepted', 'confirmed', 'approved') then
    return new;
  end if;

  raise exception 'not_allowed: Restaurants can mark an order Accepted, Preparing or Ready. Hemera updates it after that.';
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
