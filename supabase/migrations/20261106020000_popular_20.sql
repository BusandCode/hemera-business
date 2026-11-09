-- =============================================================================
-- Hemera: a meal shows "Popular" only after 20 sold in the last 30 days (was 3).
-- Admin can change the number: Pricing → E-Chop "Popular" tag. Works with the app as it is
-- (no app update needed). Safe to run more than once.
-- =============================================================================
do $$
begin
  insert into public.pricing_settings (key, value) values ('echop_popular_min_sold', '20');
exception when unique_violation then null;
          when others then raise notice 'Could not add echop_popular_min_sold: %', sqlerrm;
end $$;

-- p_min from the app is ignored: the admin setting (default 20) decides.
create or replace function public.hemera_popular_products(p_days int default 30, p_limit int default 20, p_min int default 20)
returns table (product_id uuid, sold int)
language sql
stable
security definer
set search_path = public
as $$
  select (l->>'id')::uuid, sum(greatest(coalesce(public.hemera_num(l->>'qty'), 1), 1))::int
    from public.orders o,
         jsonb_array_elements(case when jsonb_typeof(o.metadata->'lines') = 'array' then o.metadata->'lines' else '[]'::jsonb end) l
   where o.order_type = 'echop'
     and o.created_at > now() - make_interval(days => greatest(coalesce(p_days, 30), 1))
     and not public.hemera_status_dead(o.status)
     and coalesce(l->>'id', '') ~ '^[0-9a-fA-F-]{36}$'
   group by 1
  having sum(greatest(coalesce(public.hemera_num(l->>'qty'), 1), 1)) >= greatest(public.hemera_pricing('echop_popular_min_sold', 20), 1)
   order by 2 desc
   limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;
grant execute on function public.hemera_popular_products(int, int, int) to anon, authenticated;

notify pgrst, 'reload schema';
select 'popular = 20 sold' as status, public.hemera_pricing('echop_popular_min_sold', 20) as min_sold;
