-- =============================================================================
-- Hemera fixes (Nov 5)
--   1) Partners: "vendor_cannot_modify_order" when moving an order to Ready (or any step).
--      The guard that stops partners changing order details ran AFTER other database steps that
--      add their own details to the order (timestamps, payout figures, area …), so it blamed the
--      partner for them and the status snapped back. It now runs FIRST and only checks what the
--      partner actually sent.
--   2) Thrud: push + in-app notification when someone replies to your comment.
--   3) Thrud: open one video from a notification (hemera_thrud_video).
--   4) Track order: the email must match the order (the account's email or the checkout email).
--   5) Customers see which laundry partner / restaurant took their order (hemera_order_partner).
--   6) "Popular" on food: the best sellers of the last 30 days (hemera_popular_products).
-- Safe to run more than once.
-- =============================================================================

-- ---------------------------------------------------------------- 1) guard runs first
-- Triggers of the same kind run in name order; "a00_" puts the guard before all the others.
do $$
begin
  if exists (select 1 from pg_proc where proname = 'orders_guard_vendor_update' and pronamespace = 'public'::regnamespace) then
    drop trigger if exists orders_guard_vendor_update on public.orders;
    drop trigger if exists a00_orders_guard_vendor_update on public.orders;
    create trigger a00_orders_guard_vendor_update
      before update on public.orders
      for each row execute function public.orders_guard_vendor_update();
  end if;
end $$;

-- ---------------------------------------------------------------- 2) reply notifications
create or replace function public.video_comments_notify_reply()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  p record;
  v_meal text;
begin
  if new.parent_id is null then return null; end if;
  select id, user_id, body into p from public.video_comments where id = new.parent_id;
  if p.id is null or p.user_id is null or p.user_id = new.user_id then return null; end if;
  select pr.name into v_meal from public.product_videos pv join public.products pr on pr.id = pv.product_id where pv.id = new.video_id;

  begin
    perform public.hemera_notify(
      'thrud-reply:' || new.id::text, 'customer', 'thrud_reply',
      coalesce(new.author_name, 'Someone') || ' replied to your comment',
      left(new.body, 140),
      p.user_id, null, null, null, 'normal',
      jsonb_build_object('type', 'thrud_reply', 'video_id', new.video_id, 'comment_id', new.id,
                         'parent_id', p.id, 'meal', v_meal)
    );
  exception when others then null;   -- a notification problem never blocks the reply
  end;
  return null;
end;
$$;
drop trigger if exists video_comments_notify_reply_trg on public.video_comments;
create trigger video_comments_notify_reply_trg
  after insert on public.video_comments
  for each row execute function public.video_comments_notify_reply();

-- ---------------------------------------------------------------- 3) one video
create or replace function public.hemera_thrud_video(p_id uuid)
returns table (
  id uuid, video_path text, caption text, duration_sec numeric, like_count int, comment_count int,
  liked boolean, created_at timestamptz, expires_at timestamptz,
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
         pv.created_at, pv.expires_at,
         s.id, s.name, coalesce(nullif(s.logo_url, ''), nullif(v.logo_url, '')),
         p.id, p.name, p.price_kobo, coalesce(p.in_stock, true), p.image_url
    from public.product_videos pv
    join public.stores s   on s.id = pv.store_id
    join public.vendors v  on v.id = pv.vendor_id
    join public.products p on p.id = pv.product_id and p.store_id = pv.store_id
   where pv.id = p_id and public.hemera_video_live(pv.id);
$$;
grant execute on function public.hemera_thrud_video(uuid) to anon, authenticated;

-- ---------------------------------------------------------------- 4) track order
-- Order ID (ref or checkout ref) + email. The email must be the account's email or the email
-- given at checkout. Returns that order and the other orders of the same checkout.
create or replace function public.hemera_track_order(p_ref text, p_email text)
returns table (id uuid, order_type text, status text, metadata jsonb, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  with target as (
    select o.*
      from public.orders o
      left join auth.users u on u.id = o.user_id
      left join public.order_contacts c on c.order_id = o.id
     where (upper(o.metadata->>'ref') = upper(trim(p_ref)) or upper(o.metadata->>'checkout_ref') = upper(trim(p_ref)))
       and length(trim(coalesce(p_email, ''))) > 3
       and lower(trim(p_email)) in (
             lower(coalesce(u.email, '')),
             lower(coalesce(o.metadata->>'customer_email', '')),
             lower(coalesce(c.details->>'customer_email', '')),
             lower(coalesce(c.details->>'email', '')))
     order by o.created_at
     limit 1
  )
  select o.id, o.order_type, o.status,
         jsonb_strip_nulls(jsonb_build_object(
           'ref', o.metadata->'ref', 'checkout_ref', o.metadata->'checkout_ref', 'title', o.metadata->'title',
           'store_name', o.metadata->'store_name', 'items', o.metadata->'items', 'eta', o.metadata->'eta',
           'slot', o.metadata->'slot')),
         o.created_at
    from public.orders o, target t
   where o.id = t.id
      or (coalesce(t.metadata->>'checkout_ref', '') <> '' and o.metadata->>'checkout_ref' = t.metadata->>'checkout_ref')
   order by o.created_at
   limit 20;
$$;
revoke execute on function public.hemera_track_order(text, text) from public;
grant execute on function public.hemera_track_order(text, text) to anon, authenticated;

-- ---------------------------------------------------------------- 5) who took my order
create or replace function public.hemera_order_partner(p_order uuid)
returns table (vendor_id uuid, name text, logo_url text, kind text, accepted_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select v.id,
         coalesce(case when o.order_type = 'echop' then nullif(o.metadata->>'store_name', '') end,
                  (select s.name from public.stores s where s.vendor_id = v.id and s.deleted_at is null order by s.created_at desc limit 1),
                  v.business_name),
         coalesce((select nullif(s.logo_url, '') from public.stores s where s.vendor_id = v.id and s.deleted_at is null order by s.created_at desc limit 1),
                  nullif(v.logo_url, '')),
         o.order_type,
         o.accepted_at
    from public.orders o
    join public.vendors v on v.id = o.vendor_id
   where o.id = p_order and o.user_id = auth.uid();
$$;
revoke execute on function public.hemera_order_partner(uuid) from public, anon;
grant execute on function public.hemera_order_partner(uuid) to authenticated;

-- ---------------------------------------------------------------- 6) popular food
-- A meal is "Popular" when it is one of the best sellers of the last 30 days (at least 3 sold).
create or replace function public.hemera_popular_products(p_days int default 30, p_limit int default 20, p_min int default 3)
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
  having sum(greatest(coalesce(public.hemera_num(l->>'qty'), 1), 1)) >= greatest(coalesce(p_min, 3), 1)
   order by 2 desc
   limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;
grant execute on function public.hemera_popular_products(int, int, int) to anon, authenticated;

notify pgrst, 'reload schema';

select 'nov 5 fixes ready' as status,
       exists (select 1 from pg_trigger where tgname = 'a00_orders_guard_vendor_update') as partner_status_fix,
       exists (select 1 from pg_trigger where tgname = 'video_comments_notify_reply_trg') as reply_notifications;
