-- Connect the customer app to partner stores and products.
--
-- 1) Customers can read stores and products. The RESTRICTIVE policies from
--    20261018030000_store_approval_flow.sql still apply on top, so customers only ever
--    see approved stores and in-stock products of those stores.
-- 2) Existing product categories are mapped onto the customer app's category list
--    (Rice Dishes, Swallow, Soups, Grills, Drinks) where the name clearly fits.
-- 3) Every new E-Chop order is linked to the partner (vendor_id) that owns the products
--    in it, worked out from the order's items. Older orders are linked too.
--
-- Safe to run more than once.

------------------------------------------------------------------------------
-- 1) Read access for the customer app
------------------------------------------------------------------------------
drop policy if exists "Customers read stores" on public.stores;
create policy "Customers read stores"
  on public.stores for select to anon, authenticated
  using (true);

drop policy if exists "Customers read products" on public.products;
create policy "Customers read products"
  on public.products for select to anon, authenticated
  using (true);

------------------------------------------------------------------------------
-- 2) Categories: same list as the customer app
------------------------------------------------------------------------------
create or replace function public.hemera_food_category(p_raw text)
returns text
language sql
immutable
as $$
  select case
    when p_raw is null or btrim(p_raw) = '' then null
    when lower(btrim(p_raw)) in ('rice dishes','swallow','soups','grills','drinks') then
      initcap(lower(btrim(p_raw)))
    when lower(p_raw) ~ '(rice|jollof)' then 'Rice Dishes'
    when lower(p_raw) ~ '(swallow|amala|eba|fufu|pounded)' then 'Swallow'
    when lower(p_raw) ~ '(soup|egusi|ogbono)' then 'Soups'
    when lower(p_raw) ~ '(grill|suya)' then 'Grills'
    when lower(p_raw) ~ '(drink|juice|zobo)' then 'Drinks'
    else null
  end;
$$;

-- Only rows that map cleanly are changed; anything else keeps its old name and the
-- partner is asked to pick a category from the list the next time they edit it.
update public.products p
set category = public.hemera_food_category(p.category)
where public.hemera_food_category(p.category) is not null
  and p.category is distinct from public.hemera_food_category(p.category);

------------------------------------------------------------------------------
-- 3) Link E-Chop orders to the partner
------------------------------------------------------------------------------
-- The customer app saves the ordered items in metadata.lines as [{ id, name, qty, price }],
-- where id is the product id. The first item's store decides the partner.
-- p_only_open: only return a partner whose store can take orders right now.
drop function if exists public.hemera_vendor_for_lines(jsonb);
create or replace function public.hemera_vendor_for_lines(p_lines jsonb, p_only_open boolean default true)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select s.vendor_id
  from jsonb_array_elements(case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end)
       with ordinality as l(item, pos)
  join public.products p on p.id::text = l.item->>'id'
  join public.stores s on s.id = p.store_id
  where not p_only_open or public.hemera_store_sellable(s.id)
  order by l.pos
  limit 1;
$$;

create or replace function public.orders_assign_vendor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- The customer has already paid when the order is saved, so this never blocks the order:
  -- if the store stopped taking orders in the meantime, the order is saved without a partner
  -- and shows up unassigned for the admin team.
  if new.order_type = 'echop' and new.vendor_id is null then
    new.vendor_id := public.hemera_vendor_for_lines(new.metadata->'lines');
  end if;
  return new;
end;
$$;

-- Named so it runs before orders_require_approved_store_trg (triggers run in name order).
drop trigger if exists orders_assign_vendor_trg on public.orders;
create trigger orders_assign_vendor_trg
  before insert on public.orders
  for each row execute function public.orders_assign_vendor();

-- Link older E-Chop orders that were saved without a partner.
-- Done as the database owner, so the store-approval check does not block old orders.
update public.orders o
set vendor_id = public.hemera_vendor_for_lines(o.metadata->'lines', false)
where o.order_type = 'echop'
  and o.vendor_id is null
  and public.hemera_vendor_for_lines(o.metadata->'lines', false) is not null;
