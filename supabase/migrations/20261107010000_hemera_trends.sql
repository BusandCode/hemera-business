-- =============================================================================
-- Hemera Trend (admin): what's hot on E-Chop and Thrud, for a chosen period.
--   hemera_trends('restaurants' | 'products' | 'liked' | 'commented', days, limit) → jsonb
--     { rows: ranked list, activity: the latest records behind it, totals: … }
--   days = 7 / 30 / 90 …, or 0 / null for all time.
-- Called by the admin site with the service role only. Safe to run more than once.
-- =============================================================================

-- Every food line sold since a date (E-Chop orders that weren't cancelled / rejected).
create or replace function public.hemera_trend_lines(p_since timestamptz)
returns table (order_id uuid, created_at timestamptz, ref text, store_name text, product_id uuid, line_name text, qty int, price_naira numeric)
language sql
stable
security definer
set search_path = public
as $$
      select o.id as order_id, o.created_at, o.metadata->>'ref' as ref, o.metadata->>'store_name' as store_name,
             (x->>'id')::uuid as product_id, x->>'name' as line_name,
             greatest(coalesce(public.hemera_num(x->>'qty'), 1), 1)::int as qty,
             coalesce(public.hemera_num(x->>'price'), 0) as price_naira
        from public.orders o,
             jsonb_array_elements(case when jsonb_typeof(o.metadata->'lines') = 'array' then o.metadata->'lines' else '[]'::jsonb end) x
       where o.order_type = 'echop' and o.created_at >= p_since and not public.hemera_status_dead(o.status)
         and coalesce(x->>'id', '') ~* '^[0-9a-f-]{36}$';
$$;
revoke execute on function public.hemera_trend_lines(timestamptz) from public, anon, authenticated;

create or replace function public.hemera_trends(p_kind text, p_days int default 30, p_limit int default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_since timestamptz := case when coalesce(p_days, 0) > 0 then now() - make_interval(days => p_days) else '-infinity'::timestamptz end;
  v_lim   int := greatest(1, least(coalesce(p_limit, 50), 200));
  v_rows  jsonb;
  v_act   jsonb;
  v_tot   jsonb;
begin
  if p_kind = 'restaurants' then
    -- Most ordered restaurants: E-Chop orders (not cancelled / rejected) per restaurant.
    with o as (
      select o.id, o.status, o.created_at, o.total_kobo, o.metadata,
             coalesce(case when (o.metadata->>'store_id') ~* '^[0-9a-f-]{36}$' then (o.metadata->>'store_id')::uuid end,
                      (select s.id from public.stores s where s.vendor_id = o.vendor_id order by s.created_at desc limit 1)) as store_id
        from public.orders o
       where o.order_type = 'echop' and o.created_at >= v_since and not public.hemera_status_dead(o.status)
    ), g as (
      select store_id, count(*) as orders,
             sum(coalesce(public.hemera_num(metadata->>'items'), 0))::int as items,
             sum(coalesce(total_kobo, 0))::bigint as food_kobo,
             count(*) filter (where public.hemera_order_delivered('echop', status)) as delivered,
             max(created_at) as last_order
        from o where store_id is not null group by store_id
    )
    select coalesce(jsonb_agg(x order by x.orders desc, x.food_kobo desc), '[]'::jsonb) into v_rows from (
      select g.store_id as id, s.vendor_id, s.name, coalesce(nullif(s.logo_url, ''), nullif(v.logo_url, '')) as image,
             v.state, v.lga, g.orders, g.items, g.food_kobo, g.delivered, g.last_order
        from g join public.stores s on s.id = g.store_id left join public.vendors v on v.id = s.vendor_id
       order by g.orders desc, g.food_kobo desc limit v_lim
    ) x;
    select coalesce(jsonb_agg(x), '[]'::jsonb) into v_act from (
      select o.id, o.metadata->>'ref' as ref, coalesce(o.metadata->>'store_name', 'Restaurant') as name,
             coalesce(public.hemera_num(o.metadata->>'items'), 0)::int as items, o.total_kobo as amount_kobo,
             o.status, o.created_at
        from public.orders o
       where o.order_type = 'echop' and o.created_at >= v_since and not public.hemera_status_dead(o.status)
       order by o.created_at desc limit 30
    ) x;
    select jsonb_build_object('orders', count(*), 'food_kobo', coalesce(sum(total_kobo), 0)) into v_tot
      from public.orders where order_type = 'echop' and created_at >= v_since and not public.hemera_status_dead(status);

  elsif p_kind = 'products' then
    -- Best selling food: quantities sold from E-Chop orders.
    with l as (select * from public.hemera_trend_lines(v_since)
    ), g as (
      select product_id, sum(qty)::int as sold, count(distinct order_id)::int as orders,
             round(sum(qty * price_naira) * 100)::bigint as sales_kobo, max(created_at) as last_sold,
             max(line_name) as line_name, max(store_name) as store_name
        from l group by product_id
    )
    select coalesce(jsonb_agg(x order by x.sold desc, x.sales_kobo desc), '[]'::jsonb) into v_rows from (
      select g.product_id as id, coalesce(p.name, g.line_name, 'Item') as name, p.image_url as image,
             coalesce(s.name, g.store_name) as store_name, p.price_kobo, g.sold, g.orders, g.sales_kobo, g.last_sold,
             exists (select 1 from public.product_videos pv where pv.product_id = g.product_id and pv.status = 'approved') as has_video
        from g left join public.products p on p.id = g.product_id left join public.stores s on s.id = p.store_id
       order by g.sold desc, g.sales_kobo desc limit v_lim
    ) x;
    select coalesce(jsonb_agg(x), '[]'::jsonb) into v_act from (
      select order_id as id, product_id, ref, coalesce(line_name, 'Item') as name, store_name, qty,
             round(qty * price_naira * 100)::bigint as amount_kobo, created_at
        from public.hemera_trend_lines(v_since) l order by created_at desc limit 30
    ) x;
    select jsonb_build_object('sold', coalesce(sum(qty), 0), 'sales_kobo', coalesce(round(sum(qty * price_naira) * 100), 0)) into v_tot from public.hemera_trend_lines(v_since);

  elsif p_kind = 'liked' then
    -- Most liked Thrud videos (likes given in the period).
    with g as (
      select video_id, count(*)::int as likes, max(created_at) as last_like
        from public.video_likes where created_at >= v_since group by video_id
    )
    select coalesce(jsonb_agg(x order by x.likes desc, x.total_likes desc), '[]'::jsonb) into v_rows from (
      select pv.id, pv.product_id, coalesce(p.name, 'Meal') as name, p.image_url as image, s.name as store_name, pv.status,
             g.likes, pv.like_count as total_likes, pv.comment_count as total_comments, g.last_like, pv.created_at
        from g join public.product_videos pv on pv.id = g.video_id
        left join public.products p on p.id = pv.product_id left join public.stores s on s.id = pv.store_id
       order by g.likes desc, pv.like_count desc limit v_lim
    ) x;
    select coalesce(jsonb_agg(x), '[]'::jsonb) into v_act from (
      select l.video_id as id, pv.product_id, coalesce(nullif(pr.full_name, ''), 'Customer') as who, coalesce(p.name, 'Meal') as name,
             s.name as store_name, l.created_at
        from public.video_likes l
        join public.product_videos pv on pv.id = l.video_id
        left join public.products p on p.id = pv.product_id left join public.stores s on s.id = pv.store_id
        left join public.profiles pr on pr.id = l.user_id
       where l.created_at >= v_since
       order by l.created_at desc limit 30
    ) x;
    select jsonb_build_object('likes', count(*)) into v_tot from public.video_likes where created_at >= v_since;

  elsif p_kind = 'commented' then
    -- Most commented Thrud videos (comments + replies written in the period).
    with g as (
      select video_id, count(*)::int as comments, max(created_at) as last_comment
        from public.video_comments where created_at >= v_since group by video_id
    )
    select coalesce(jsonb_agg(x order by x.comments desc, x.total_comments desc), '[]'::jsonb) into v_rows from (
      select pv.id, pv.product_id, coalesce(p.name, 'Meal') as name, p.image_url as image, s.name as store_name, pv.status,
             g.comments, pv.comment_count as total_comments, pv.like_count as total_likes, g.last_comment, pv.created_at
        from g join public.product_videos pv on pv.id = g.video_id
        left join public.products p on p.id = pv.product_id left join public.stores s on s.id = pv.store_id
       order by g.comments desc, pv.comment_count desc limit v_lim
    ) x;
    select coalesce(jsonb_agg(x), '[]'::jsonb) into v_act from (
      select c.video_id as id, pv.product_id, coalesce(nullif(c.author_name, ''), 'Customer') as who, c.body,
             coalesce(p.name, 'Meal') as name, s.name as store_name, c.created_at
        from public.video_comments c
        join public.product_videos pv on pv.id = c.video_id
        left join public.products p on p.id = pv.product_id left join public.stores s on s.id = pv.store_id
       where c.created_at >= v_since
       order by c.created_at desc limit 30
    ) x;
    select jsonb_build_object('comments', count(*)) into v_tot from public.video_comments where created_at >= v_since;

  else
    raise exception 'bad_kind: Use restaurants, products, liked or commented.';
  end if;

  return jsonb_build_object('kind', p_kind, 'days', coalesce(p_days, 0), 'rows', v_rows, 'activity', v_act, 'totals', v_tot);
end;
$$;
revoke execute on function public.hemera_trends(text, int, int) from public, anon, authenticated;
grant execute on function public.hemera_trends(text, int, int) to service_role;

notify pgrst, 'reload schema';
select 'hemera trend ready' as status,
       jsonb_array_length(public.hemera_trends('restaurants', 0, 5)->'rows') as restaurants_with_orders;
