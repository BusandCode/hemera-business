-- =============================================================================
-- Hemera: Thrud — short food videos (max 15 seconds) from E-Chop restaurants, like reels.
--
--   product_videos  : a restaurant uploads a video of one of its products (Hemera Business → Thrud videos).
--                     Every video waits for Hemera (admin → Thrud Videos) before customers see it.
--   video_likes     : customers like / unlike.
--   video_comments  : customers comment.
-- Customers watch in E-Chop → View Thrud: the restaurant's picture, Favourite (the restaurant),
-- Like, Comments, and Add to cart (adds the PRODUCT, not the video).
-- Videos are stored in the public bucket "product-videos" (folder = the restaurant's partner id).
-- Safe to run more than once.
-- =============================================================================

create table if not exists public.product_videos (
  id            uuid primary key default gen_random_uuid(),
  vendor_id     uuid not null references public.vendors (id) on delete cascade,
  store_id      uuid not null references public.stores (id) on delete cascade,
  product_id    uuid not null references public.products (id) on delete cascade,
  video_path    text not null,
  caption       text check (caption is null or char_length(caption) <= 150),
  duration_sec  numeric not null check (duration_sec > 0 and duration_sec <= 15.5),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reject_reason text,
  like_count    integer not null default 0,
  comment_count integer not null default 0,
  created_at    timestamptz not null default now(),
  reviewed_at   timestamptz
);
create index if not exists product_videos_feed_idx on public.product_videos (status, created_at desc);
create index if not exists product_videos_vendor_idx on public.product_videos (vendor_id, created_at desc);

create table if not exists public.video_likes (
  video_id   uuid not null references public.product_videos (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (video_id, user_id)
);

create table if not exists public.video_comments (
  id          uuid primary key default gen_random_uuid(),
  video_id    uuid not null references public.product_videos (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  author_name text,
  body        text not null check (char_length(trim(body)) between 1 and 300),
  created_at  timestamptz not null default now()
);
create index if not exists video_comments_video_idx on public.video_comments (video_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Who can see / do what
alter table public.product_videos enable row level security;
alter table public.video_likes    enable row level security;
alter table public.video_comments enable row level security;

-- A video is "live" when Hemera approved it and the restaurant, store and product can sell.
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
      join public.stores s   on s.id = pv.store_id
      join public.vendors v  on v.id = pv.vendor_id
      join public.products p on p.id = pv.product_id
     where pv.id = p_video
       and pv.status = 'approved'
       and s.status = 'approved' and s.deleted_at is null
       and v.status = 'active' and v.deleted_at is null
       and coalesce(p.review_status, 'approved') = 'approved'
  );
$$;

drop policy if exists "See live videos and your own" on public.product_videos;
create policy "See live videos and your own" on public.product_videos
  for select to anon, authenticated
  using (
    public.hemera_video_live(id)
    or exists (select 1 from public.vendors v where v.id = vendor_id and v.user_id = auth.uid())
  );

drop policy if exists "Restaurants add videos of their products" on public.product_videos;
create policy "Restaurants add videos of their products" on public.product_videos
  for insert to authenticated
  with check (
    exists (select 1 from public.vendors v
             where v.id = product_videos.vendor_id and v.user_id = auth.uid() and v.status = 'active' and v.deleted_at is null
               and lower(coalesce(v.category, '')) not like '%wash%')
    and exists (select 1 from public.stores s where s.id = product_videos.store_id
                 and s.vendor_id = product_videos.vendor_id and s.deleted_at is null)
    and exists (select 1 from public.products p where p.id = product_videos.product_id
                 and p.store_id = product_videos.store_id)
  );

drop policy if exists "Restaurants delete their videos" on public.product_videos;
create policy "Restaurants delete their videos" on public.product_videos
  for delete to authenticated
  using (exists (select 1 from public.vendors v where v.id = vendor_id and v.user_id = auth.uid()));

revoke update on public.product_videos from anon, authenticated;
grant select on public.product_videos to anon, authenticated;
grant insert, delete on public.product_videos to authenticated;

drop policy if exists "Customers see their likes" on public.video_likes;
create policy "Customers see their likes" on public.video_likes
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "Customers like live videos" on public.video_likes;
create policy "Customers like live videos" on public.video_likes
  for insert to authenticated with check (user_id = auth.uid() and public.hemera_video_live(video_id));
drop policy if exists "Customers unlike" on public.video_likes;
create policy "Customers unlike" on public.video_likes
  for delete to authenticated using (user_id = auth.uid());
grant select, insert, delete on public.video_likes to authenticated;

drop policy if exists "Comments on live videos" on public.video_comments;
create policy "Comments on live videos" on public.video_comments
  for select to anon, authenticated
  using (public.hemera_video_live(video_id)
         or exists (select 1 from public.product_videos pv join public.vendors v on v.id = pv.vendor_id
                     where pv.id = video_id and v.user_id = auth.uid()));
drop policy if exists "Customers comment on live videos" on public.video_comments;
create policy "Customers comment on live videos" on public.video_comments
  for insert to authenticated with check (user_id = auth.uid() and public.hemera_video_live(video_id));
drop policy if exists "Customers delete their comments" on public.video_comments;
create policy "Customers delete their comments" on public.video_comments
  for delete to authenticated using (user_id = auth.uid());
grant select on public.video_comments to anon, authenticated;
grant insert, delete on public.video_comments to authenticated;

-- -----------------------------------------------------------------------------
-- Rules
-- New videos always wait for Hemera; the app can't approve its own video.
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
    if coalesce(new.video_path, '') not like new.vendor_id::text || '/%' then
      raise exception 'bad_file: The video was not uploaded correctly. Please try again.';
    end if;
    if (select count(*) from public.product_videos where vendor_id = new.vendor_id and status = 'pending') >= 10 then
      raise exception 'too_many: You have 10 videos waiting for review. Wait for Hemera to review them first.';
    end if;
    return new;
  end if;
  if new.status is distinct from old.status then
    new.reviewed_at := case when new.status = 'pending' then null else now() end;
    if new.status <> 'rejected' then new.reject_reason := null; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists product_videos_guard_trg on public.product_videos;
create trigger product_videos_guard_trg
  before insert or update on public.product_videos
  for each row execute function public.product_videos_guard();

-- Tell the restaurant when Hemera decides.
create or replace function public.product_videos_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_name text;
begin
  if new.status is not distinct from old.status or new.status not in ('approved', 'rejected') then return new; end if;
  select name into v_name from public.products where id = new.product_id;
  begin
    insert into public.vendor_notifications (vendor_id, kind, title, body)
    values (new.vendor_id, 'store',
      case when new.status = 'approved' then 'Video approved' else 'Video not approved' end,
      case when new.status = 'approved'
        then 'Your video of "' || coalesce(v_name, 'your product') || '" is now live on Thrud.'
        else 'Your video of "' || coalesce(v_name, 'your product') || '" was not approved'
             || coalesce(': ' || rtrim(nullif(trim(new.reject_reason), ''), '.') || '.', '.')
             || ' You can upload a new one.' end);
  exception when others then raise warning 'video notice failed: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists product_videos_notify_trg on public.product_videos;
create trigger product_videos_notify_trg
  after update of status on public.product_videos
  for each row execute function public.product_videos_notify();

-- Like / comment counters, and the commenter's first name.
create or replace function public.video_likes_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.product_videos
     set like_count = greatest(0, like_count + case when tg_op = 'INSERT' then 1 else -1 end)
   where id = coalesce(new.video_id, old.video_id);
  return null;
end;
$$;
drop trigger if exists video_likes_count_trg on public.video_likes;
create trigger video_likes_count_trg after insert or delete on public.video_likes
  for each row execute function public.video_likes_count();

create or replace function public.video_comments_before()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.body := trim(new.body);
  select nullif(split_part(trim(coalesce(full_name, '')), ' ', 1), '') into new.author_name
    from public.profiles where id = new.user_id;
  new.author_name := coalesce(new.author_name, 'Customer');
  return new;
end;
$$;
drop trigger if exists video_comments_before_trg on public.video_comments;
create trigger video_comments_before_trg before insert on public.video_comments
  for each row execute function public.video_comments_before();

create or replace function public.video_comments_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.product_videos
     set comment_count = greatest(0, comment_count + case when tg_op = 'INSERT' then 1 else -1 end)
   where id = coalesce(new.video_id, old.video_id);
  return null;
end;
$$;
drop trigger if exists video_comments_count_trg on public.video_comments;
create trigger video_comments_count_trg after insert or delete on public.video_comments
  for each row execute function public.video_comments_count();

-- -----------------------------------------------------------------------------
-- Customer feed: newest live videos with the restaurant and product, and whether I liked it.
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
    join public.products p on p.id = pv.product_id
   where pv.status = 'approved'
     and s.status = 'approved' and s.deleted_at is null
     and v.status = 'active' and v.deleted_at is null
     and coalesce(p.review_status, 'approved') = 'approved'
     and (p_before is null or pv.created_at < p_before)
   order by pv.created_at desc
   limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;
revoke execute on function public.hemera_thrud_feed(int, timestamptz) from public;
grant execute on function public.hemera_thrud_feed(int, timestamptz) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Storage: public bucket; restaurants upload / delete only in their own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-videos', 'product-videos', true, 52428800, array['video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Restaurants upload their videos" on storage.objects;
create policy "Restaurants upload their videos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'product-videos'
    and (storage.foldername(name))[1] in (select v.id::text from public.vendors v where v.user_id = auth.uid())
  );
drop policy if exists "Restaurants remove their videos" on storage.objects;
create policy "Restaurants remove their videos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'product-videos'
    and (storage.foldername(name))[1] in (select v.id::text from public.vendors v where v.user_id = auth.uid())
  );

do $$ begin
  alter publication supabase_realtime add table public.product_videos;
exception when others then null; end $$;

notify pgrst, 'reload schema';
