-- Thrud: a video shows only when customers can also open its restaurant and its meal.
-- Uses the same rules as E-Chop (approved store, active partner inside the service area, approved meal).
-- Before this, a video could show for a restaurant customers can't see ("Couldn't load this partner",
-- "Not available" on Add to cart).

create or replace function public.hemera_video_live(p_video uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.product_videos pv
      join public.products p on p.id = pv.product_id
     where pv.id = p_video
       and pv.status = 'approved'
       and p.store_id = pv.store_id
       and p.review_status = 'approved'
       and public.hemera_store_sellable(pv.store_id)
  );
$$;

create or replace function public.hemera_thrud_feed(p_limit int default 20, p_before timestamptz default null)
returns table (
  id uuid, video_path text, caption text, duration_sec numeric, like_count int, comment_count int,
  liked boolean, created_at timestamptz,
  store_id uuid, store_name text, store_logo text,
  product_id uuid, product_name text, product_price_kobo bigint, product_in_stock boolean, product_image text
)
language sql
stable
security definer
set search_path = public
as $$
  select pv.id, pv.video_path, pv.caption, pv.duration_sec, pv.like_count, pv.comment_count,
         exists (select 1 from public.video_likes l where l.video_id = pv.id and l.user_id = auth.uid()),
         pv.created_at,
         s.id, s.name, coalesce(nullif(s.logo_url, ''), nullif(v.logo_url, '')),
         p.id, p.name, p.price_kobo, coalesce(p.in_stock, true), p.image_url
    from public.product_videos pv
    join public.stores s   on s.id = pv.store_id
    join public.vendors v  on v.id = pv.vendor_id
    join public.products p on p.id = pv.product_id and p.store_id = pv.store_id
   where pv.status = 'approved'
     and p.review_status = 'approved'
     and public.hemera_store_sellable(s.id)
     and (p_before is null or pv.created_at < p_before)
   order by pv.created_at desc
   limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;
revoke execute on function public.hemera_thrud_feed(int, timestamptz) from public;
grant execute on function public.hemera_thrud_feed(int, timestamptz) to anon, authenticated;

-- Check: every approved video and why it does / doesn't show to customers.
select pv.id as video_id, s.name as restaurant, p.name as meal,
       s.status as store_status, v.status as partner_status, v.state, v.lga,
       public.hemera_in_service_area(v.state, v.lga) as in_service_area,
       p.review_status as meal_review, p.in_stock,
       public.hemera_video_live(pv.id) as shows_on_thrud
  from public.product_videos pv
  join public.stores s on s.id = pv.store_id
  join public.vendors v on v.id = pv.vendor_id
  join public.products p on p.id = pv.product_id
 where pv.status = 'approved'
 order by pv.created_at desc;
