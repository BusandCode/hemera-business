-- =============================================================================
-- Hemera: Thrud v2
--   1) Videos stay on Thrud until the restaurant or Hemera deletes them (no automatic removal).
--   2) Replies: customers can reply under a comment (one level).
--   3) Feed: "For You" = restaurants in the customer's state (their LGA first);
--      "Following" = the restaurants they added to favourites. Videos the customer has already
--      watched go to the back, so every visit starts with new ones.
-- Needs 20261104010000_thrud_videos.sql and 20261104020000_thrud_same_rules.sql first.
-- Safe to run more than once.
-- =============================================================================

-- ---------------------------------------------------------------- 1) no expiry
-- (An earlier draft removed videos after a day. That is switched off: videos stay.)
alter table public.product_videos add column if not exists expires_at timestamptz;
update public.product_videos set expires_at = null where expires_at is not null;

create or replace function public.product_videos_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if not public.hemera_is_privileged() then
      new.status := 'pending';
      new.reject_reason := null;
      new.reviewed_at := null;
      new.like_count := 0;
      new.comment_count := 0;
    end if;
    new.expires_at := null;
    if coalesce(new.video_path, '') not like new.vendor_id::text || '/%' then
      raise exception 'bad_file: The video was not uploaded correctly. Please try again.';
    end if;
    if (select count(*) from public.product_videos where vendor_id = new.vendor_id and status = 'pending') >= 10 then
      raise exception 'too_many: You have 10 videos waiting for review. Wait for Hemera to review them first.';
    end if;
    return new;
  end if;
  new.expires_at := null;
  if new.status is distinct from old.status then
    new.reviewed_at := case when new.status = 'pending' then null else now() end;
    if new.status <> 'rejected' then new.reject_reason := null; end if;
  end if;
  return new;
end;
$$;

-- Live = approved, and its restaurant + meal can be seen by customers.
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
       and (pv.expires_at is null or pv.expires_at > now())
       and p.store_id = pv.store_id
       and p.review_status = 'approved'
       and public.hemera_store_sellable(pv.store_id)
  );
$$;

drop function if exists public.hemera_thrud_expired(int);

-- ---------------------------------------------------------------- 2) replies
alter table public.video_comments add column if not exists parent_id uuid references public.video_comments (id) on delete cascade;
create index if not exists video_comments_parent_idx on public.video_comments (parent_id) where parent_id is not null;

create or replace function public.video_comments_before()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_parent record;
begin
  new.body := trim(new.body);
  select split_part(coalesce(nullif(trim(full_name), ''), 'Customer'), ' ', 1) into new.author_name
    from public.profiles where id = new.user_id;
  new.author_name := coalesce(new.author_name, 'Customer');
  if new.parent_id is not null then
    select id, video_id, parent_id into v_parent from public.video_comments where id = new.parent_id;
    if v_parent.id is null or v_parent.video_id <> new.video_id then
      raise exception 'bad_reply: That comment is no longer there.';
    end if;
    -- Replies stay one level deep: replying to a reply attaches to the same top comment.
    if v_parent.parent_id is not null then new.parent_id := v_parent.parent_id; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists video_comments_before_trg on public.video_comments;
create trigger video_comments_before_trg before insert on public.video_comments
  for each row execute function public.video_comments_before();

-- Count every comment and reply, and keep the count right when a comment with replies is deleted.
create or replace function public.video_comments_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.product_videos pv
     set comment_count = (select count(*) from public.video_comments c where c.video_id = pv.id)
   where pv.id = coalesce(new.video_id, old.video_id);
  return null;
end;
$$;

-- ---------------------------------------------------------------- 3) feed
create or replace function public.hemera_thrud_feed2(
  p_state     text    default null,
  p_lga       text    default null,
  p_store_ids uuid[]  default null,   -- Following: the customer's favourite restaurants
  p_seen      uuid[]  default null,   -- videos already watched: shown last
  p_limit     int     default 8,
  p_offset    int     default 0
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
  select * from (
    select pv.id, pv.video_path, pv.caption, pv.duration_sec, pv.like_count, pv.comment_count,
           exists (select 1 from public.video_likes l where l.video_id = pv.id and l.user_id = auth.uid()) as liked,
           pv.created_at, pv.expires_at,
           s.id as store_id, s.name as store_name, coalesce(nullif(s.logo_url, ''), nullif(v.logo_url, '')) as store_logo,
           p.id as product_id, p.name as product_name, p.price_kobo as product_price_kobo,
           coalesce(p.in_stock, true) as product_in_stock, p.image_url as product_image,
           (p_lga is not null and public.hemera_norm(v.lga) = public.hemera_norm(p_lga)) as same_lga,
           (pv.id = any(coalesce(p_seen, '{}'))) as seen
      from public.product_videos pv
      join public.stores s   on s.id = pv.store_id
      join public.vendors v  on v.id = pv.vendor_id
      join public.products p on p.id = pv.product_id and p.store_id = pv.store_id
     where pv.status = 'approved'
       and (pv.expires_at is null or pv.expires_at > now())
       and p.review_status = 'approved'
       and public.hemera_store_sellable(s.id)
       and (
         case when p_store_ids is not null then s.id = any(p_store_ids)
              when nullif(trim(coalesce(p_state, '')), '') is not null then public.hemera_norm(v.state) = public.hemera_norm(p_state)
              else true end
       )
  ) f
  order by f.seen, f.same_lga desc, f.created_at desc, f.id
  limit greatest(1, least(coalesce(p_limit, 8), 30))
  offset greatest(0, coalesce(p_offset, 0));
$$;
revoke execute on function public.hemera_thrud_feed2(text, text, uuid[], uuid[], int, int) from public;
grant execute on function public.hemera_thrud_feed2(text, text, uuid[], uuid[], int, int) to anon, authenticated;

-- ---------------------------------------------------------------- no cleanup job
-- Remove the hourly cleanup job if an earlier draft created it.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'hemera-thrud-cleanup';
  end if;
exception when others then null;
end $$;

select 'thrud v2 ready' as status,
       (select count(*) from public.product_videos where status = 'approved') as approved_videos;
