-- =============================================================================
-- Hemera: Thrud search — find videos by meal, restaurant, food category or caption.
-- Same rules as the feed: approved videos of restaurants and meals customers can see.
-- Searches the customer's state first (their LGA on top); if the state has no match, all areas.
-- Admin: hemera_thrud_stats() — totals and top videos / restaurants (service role only).
-- Needs the Thrud migrations (20261104010000 … 20261104030000). Safe to run more than once.
-- =============================================================================

create or replace function public.hemera_thrud_search(
  p_query text,
  p_state text default null,
  p_lga   text default null,
  p_limit int  default 30
)
returns table (
  id uuid, video_path text, caption text, duration_sec numeric, like_count int, comment_count int,
  liked boolean, created_at timestamptz, expires_at timestamptz,
  store_id uuid, store_name text, store_logo text,
  product_id uuid, product_name text, product_price_kobo bigint, product_in_stock boolean, product_image text,
  same_lga boolean, seen boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with q as (select '%' || replace(replace(lower(trim(coalesce(p_query, ''))), '%', ''), '_', '') || '%' as pat),
  hits as (
    select pv.id, pv.video_path, pv.caption, pv.duration_sec, pv.like_count, pv.comment_count,
           exists (select 1 from public.video_likes l where l.video_id = pv.id and l.user_id = auth.uid()) as liked,
           pv.created_at, pv.expires_at,
           s.id as store_id, s.name as store_name, coalesce(nullif(s.logo_url, ''), nullif(v.logo_url, '')) as store_logo,
           p.id as product_id, p.name as product_name, p.price_kobo as product_price_kobo,
           coalesce(p.in_stock, true) as product_in_stock, p.image_url as product_image,
           (p_lga is not null and public.hemera_norm(v.lga) = public.hemera_norm(p_lga)) as same_lga,
           false as seen,
           (nullif(trim(coalesce(p_state, '')), '') is not null and public.hemera_norm(v.state) = public.hemera_norm(p_state)) as same_state,
           (lower(p.name) like (select pat from q) or lower(s.name) like (select pat from q)) as strong
      from public.product_videos pv
      join public.stores s   on s.id = pv.store_id
      join public.vendors v  on v.id = pv.vendor_id
      join public.products p on p.id = pv.product_id and p.store_id = pv.store_id
     where length(trim(coalesce(p_query, ''))) >= 2
       and pv.status = 'approved'
       and (pv.expires_at is null or pv.expires_at > now())
       and p.review_status = 'approved'
       and public.hemera_store_sellable(s.id)
       and (lower(p.name) like (select pat from q)
         or lower(s.name) like (select pat from q)
         or lower(coalesce(p.category, '')) like (select pat from q)
         or lower(coalesce(pv.caption, '')) like (select pat from q))
  )
  select id, video_path, caption, duration_sec, like_count, comment_count, liked, created_at, expires_at,
         store_id, store_name, store_logo, product_id, product_name, product_price_kobo, product_in_stock, product_image,
         same_lga, seen
    from hits
   where same_state or not exists (select 1 from hits h where h.same_state)
   order by strong desc, same_lga desc, like_count desc, created_at desc
   limit greatest(1, least(coalesce(p_limit, 30), 50));
$$;
revoke execute on function public.hemera_thrud_search(text, text, text, int) from public;
grant execute on function public.hemera_thrud_search(text, text, text, int) to anon, authenticated;

-- Admin dashboard numbers for Thrud (called by the admin site with the service role).
create or replace function public.hemera_thrud_stats(p_top int default 5)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with live as (
    select pv.*, s.name as store_name, p.name as product_name
      from public.product_videos pv
      left join public.stores s on s.id = pv.store_id
      left join public.products p on p.id = pv.product_id
     where pv.status = 'approved'
  )
  select jsonb_build_object(
    'live_videos',    (select count(*) from live),
    'pending_videos', (select count(*) from public.product_videos where status = 'pending'),
    'total_likes',    (select coalesce(sum(like_count), 0) from live),
    'total_comments', (select coalesce(sum(comment_count), 0) from live),
    'most_liked', coalesce((select jsonb_agg(x) from (
        select id, store_name, product_name, like_count, comment_count, created_at
          from live where like_count > 0 order by like_count desc, created_at desc limit p_top) x), '[]'::jsonb),
    'most_commented', coalesce((select jsonb_agg(x) from (
        select id, store_name, product_name, like_count, comment_count, created_at
          from live where comment_count > 0 order by comment_count desc, created_at desc limit p_top) x), '[]'::jsonb),
    'top_restaurants', coalesce((select jsonb_agg(x) from (
        select store_id, max(store_name) as store_name, count(*)::int as videos,
               sum(like_count)::int as likes, sum(comment_count)::int as comments,
               (select count(*)::int from public.store_favorites f where f.store_id = live.store_id) as followers
          from live group by store_id
         order by sum(like_count) desc, sum(comment_count) desc limit p_top) x), '[]'::jsonb)
  );
$$;
revoke execute on function public.hemera_thrud_stats(int) from public, anon, authenticated;
grant execute on function public.hemera_thrud_stats(int) to service_role;

notify pgrst, 'reload schema';

select 'thrud search ready' as status;
