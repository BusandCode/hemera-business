-- =============================================================================
-- Hemera: favourite restaurants saved in the database (were only on the phone).
--   store_favorites : one row per customer + restaurant they added to favourites (the heart).
--   - Customers keep their favourites when they reinstall or sign in on another phone,
--     and their Thrud "Following" tab follows them.
--   - Partners see how many customers have their restaurant in favourites (not who).
--   - Admin sees the count on the partner page (Store & menu).
-- Safe to run more than once.
-- =============================================================================

create table if not exists public.store_favorites (
  user_id    uuid not null references auth.users (id) on delete cascade,
  store_id   uuid not null references public.stores (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, store_id)
);
create index if not exists store_favorites_store_idx on public.store_favorites (store_id);

alter table public.store_favorites enable row level security;

drop policy if exists "Customers see their favourites" on public.store_favorites;
create policy "Customers see their favourites" on public.store_favorites
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "Customers add favourites" on public.store_favorites;
create policy "Customers add favourites" on public.store_favorites
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "Customers remove favourites" on public.store_favorites;
create policy "Customers remove favourites" on public.store_favorites
  for delete to authenticated using (user_id = auth.uid());

revoke all on public.store_favorites from anon;
grant select, insert, delete on public.store_favorites to authenticated;

-- Partner: how many customers have my restaurant in favourites (a number only, never who).
create or replace function public.hemera_my_store_followers()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::int
    from public.store_favorites f
    join public.stores s  on s.id = f.store_id
    join public.vendors v on v.id = s.vendor_id
   where v.user_id = auth.uid();
$$;
revoke execute on function public.hemera_my_store_followers() from public, anon;
grant execute on function public.hemera_my_store_followers() to authenticated;

select 'favourites saved in the database' as status, (select count(*) from public.store_favorites) as favourites;
