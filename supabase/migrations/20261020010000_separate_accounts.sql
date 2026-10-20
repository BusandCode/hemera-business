-- =============================================================================
-- Hemera: partner accounts and customer accounts are kept apart.
--
-- One email = one kind of account:
--   • partner  = has a business (vendors row) or registered in Hemera Business
--   • customer = everyone else
-- The customer app signs partner accounts out ("use a different email"), and Hemera
-- Business signs customer accounts out. The database also refuses:
--   • customer orders / checkouts from a partner account
--   • a new business (vendors row) for an account that has already ordered as a customer
-- Admin accounts are not affected. Safe to run more than once.
-- =============================================================================

create or replace function public.hemera_account_kind_of(p_user uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_user is null then null
    when exists (select 1 from public.vendors v where v.user_id = p_user) then 'partner'
    when exists (select 1 from auth.users u where u.id = p_user
                   and lower(coalesce(u.raw_user_meta_data->>'role', '')) in ('vendor', 'partner')) then 'partner'
    else 'customer'
  end;
$$;

revoke execute on function public.hemera_account_kind_of(uuid) from public, anon, authenticated;

-- What the apps call after sign-in: 'partner' or 'customer' for the signed-in account.
create or replace function public.hemera_account_kind()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select public.hemera_account_kind_of(auth.uid());
$$;

revoke execute on function public.hemera_account_kind() from public, anon;
grant execute on function public.hemera_account_kind() to authenticated;

-------------------------------------------------------------------------------
-- Partner accounts can't place customer orders
-------------------------------------------------------------------------------
create or replace function public.hemera_block_partner_orders()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.user_id is not null and public.hemera_account_kind_of(new.user_id) = 'partner' then
    raise exception 'partner_account: This email is registered for Hemera Business. Please use a different email to order on Hemera.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists orders_block_partner_trg on public.orders;
create trigger orders_block_partner_trg
  before insert on public.orders
  for each row execute function public.hemera_block_partner_orders();

drop trigger if exists pending_orders_block_partner_trg on public.pending_orders;
create trigger pending_orders_block_partner_trg
  before insert on public.pending_orders
  for each row execute function public.hemera_block_partner_orders();

-------------------------------------------------------------------------------
-- An account that already ordered as a customer can't open a business
-------------------------------------------------------------------------------
create or replace function public.hemera_block_customer_vendor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.hemera_is_privileged() then return new; end if;   -- admin dashboard / SQL editor
  if new.user_id is not null
     and not exists (select 1 from auth.users u where u.id = new.user_id
                       and lower(coalesce(u.raw_user_meta_data->>'role', '')) in ('vendor', 'partner'))
     and exists (select 1 from public.orders o where o.user_id = new.user_id) then
    raise exception 'customer_account: This email is already used on the Hemera customer app. Please register your business with a different email.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists vendors_block_customer_trg on public.vendors;
create trigger vendors_block_customer_trg
  before insert on public.vendors
  for each row execute function public.hemera_block_customer_vendor();

notify pgrst, 'reload schema';

-- Accounts that are already both (have a business AND customer orders). Fix these by hand.
select u.email, v.business_name, v.category,
       (select count(*) from public.orders o where o.user_id = u.id) as customer_orders
  from public.vendors v
  join auth.users u on u.id = v.user_id
 where exists (select 1 from public.orders o where o.user_id = u.id);
