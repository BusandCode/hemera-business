-- =============================================================================
-- Hemera: service area (where Hemera works right now)
--
-- Customers only see and order from partners inside the service area, and only laundries
-- inside it get E-Wash requests. Starts with Lokoja, Kogi State. Partners outside it keep
-- their accounts; they just don't show to customers until their area is added.
--
-- Add an area later:
--   insert into public.hemera_service_areas (state, lga) values ('Kogi', 'Adavi');
-- A whole state (every LGA):
--   insert into public.hemera_service_areas (state, lga) values ('Kogi', null);
-- Switch one off:
--   update public.hemera_service_areas set active = false where state = 'Kogi' and lga = 'Adavi';
-- (No active area at all = no limit: partners everywhere show.)
--
-- Safe to run more than once. The table at the bottom explains, for every partner,
-- whether customers can see them and why not.
-- =============================================================================

create table if not exists public.hemera_service_areas (
  id         uuid primary key default gen_random_uuid(),
  state      text not null,
  lga        text,                       -- null = the whole state
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists hemera_service_areas_uniq
  on public.hemera_service_areas (lower(trim(state)), lower(trim(coalesce(lga, ''))));
alter table public.hemera_service_areas enable row level security;
drop policy if exists "Anyone reads service areas" on public.hemera_service_areas;
create policy "Anyone reads service areas" on public.hemera_service_areas for select to anon, authenticated using (true);
grant select on public.hemera_service_areas to anon, authenticated;

insert into public.hemera_service_areas (state, lga) values ('Kogi', 'Lokoja')
on conflict do nothing;

-- Is this state/LGA inside an active service area? ("Kogi State" = "Kogi", "Lokoja LGA" = "Lokoja")
create or replace function public.hemera_in_service_area(p_state text, p_lga text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when not exists (select 1 from public.hemera_service_areas where active) then true
    else exists (
      select 1 from public.hemera_service_areas a
       where a.active
         and public.hemera_norm(a.state) = public.hemera_norm(p_state)
         and (a.lga is null or public.hemera_norm(a.lga) = public.hemera_norm(p_lga))
    )
  end;
$$;
grant execute on function public.hemera_in_service_area(text, text) to anon, authenticated;

-- A partner customers can buy from: active, not deleted, inside the service area.
create or replace function public.hemera_vendor_live(p_vendor_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.vendors v
     where v.id = p_vendor_id and v.status = 'active' and v.deleted_at is null
       and public.hemera_in_service_area(v.state, v.lga)
  );
$$;

-------------------------------------------------------------------------------
-- E-Chop: restaurants customers see / can order from
-------------------------------------------------------------------------------
drop policy if exists "Customers see approved stores only" on public.stores;
create policy "Customers see approved stores only"
  on public.stores as restrictive for select to anon, authenticated
  using (
    public.hemera_vendor_mine(vendor_id)
    or (status = 'approved' and deleted_at is null and public.hemera_vendor_live(vendor_id))
  );

create or replace function public.hemera_store_sellable(p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.stores s
     where s.id = p_store_id and s.status = 'approved' and s.deleted_at is null
       and public.hemera_vendor_live(s.vendor_id)
  );
$$;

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
      and public.hemera_vendor_live(v.id)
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
    and public.hemera_vendor_live(v.id)
    and coalesce(v.accepting_orders, true) = true
    and public.hemera_schedule_open_at(s.hours_schedule);
$$;
grant execute on function public.hemera_orderable_store_ids() to anon, authenticated;

-------------------------------------------------------------------------------
-- E-Wash: only laundries inside the service area get requests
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
    -- E-Chop restaurants already get "New order assigned" from notify_new_order_trigger.
    -- Plan purchases (metadata.kind = 'subscription') are payments: no laundry is told.
    if new.order_type = 'ewash' and new.vendor_id is null
       and coalesce(new.metadata->>'kind', '') <> 'subscription' then
      for v in
        select id from public.vendors
         where lower(coalesce(category, '')) like '%wash%' and status = 'active'
           and deleted_at is null
           and coalesce(accepting_orders, true) = true
           and public.hemera_in_service_area(state, lga)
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
         and (not public.hemera_laundry_matches(v.state, v.lga, p_meta)
              or not public.hemera_in_service_area(v.state, v.lga))
    )
  end;
$$;

notify pgrst, 'reload schema';

-------------------------------------------------------------------------------
-- Report: every partner, and whether customers can see them (and why not)
-------------------------------------------------------------------------------
select * from (
select v.business_name                                  as partner,
       v.category,
       coalesce(v.lga, '?') || ', ' || coalesce(v.state, '?') as location,
       case
         when v.deleted_at is not null                    then 'NO: partner deleted'
         when v.status <> 'active'                        then 'NO: partner ' || v.status || ' (approve in Partner Requests)'
         when not public.hemera_in_service_area(v.state, v.lga) then 'NO: outside service area'
         when v.category = 'echop' and s.id is null       then 'NO: no store created yet'
         when v.category = 'echop' and s.status <> 'approved' then 'NO: store ' || s.status || ' (approve in partner page, Store tab)'
         when v.category = 'echop' and coalesce(p.approved_in_stock, 0) = 0 then 'SHOWS, but no menu: ' ||
              coalesce(p.pending, 0) || ' product(s) waiting in Product Review, ' ||
              coalesce(p.out_of_stock, 0) || ' out of stock'
         when v.category = 'echop' and not public.hemera_store_orderable(s.id) then 'SHOWS as Closed (hours or Accepting orders off)'
         else 'YES'
       end                                              as customers_see_it,
       coalesce(p.approved_in_stock, 0)                 as live_products,
       coalesce(p.pending, 0)                           as products_in_review
  from public.vendors v
  left join public.stores s on s.vendor_id = v.id and s.deleted_at is null
  left join lateral (
    select count(*) filter (where pr.review_status = 'approved' and pr.in_stock) as approved_in_stock,
           count(*) filter (where pr.review_status = 'pending')                  as pending,
           count(*) filter (where not pr.in_stock)                               as out_of_stock
      from public.products pr where pr.store_id = s.id
  ) p on true
) r
order by r.customers_see_it <> 'YES', r.category, r.partner;
