-- Product photos + hide out-of-stock products from customers.
-- Safe to run more than once.

-- 1) Photo URL on products
alter table public.products add column if not exists image_url text;

-- 2) Public bucket for product photos (anyone can view, so customers see them)
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do update set public = true;

-- Partners may upload/replace/delete only inside their own folder: <vendor_id>/...
drop policy if exists "Partners upload product images" on storage.objects;
create policy "Partners upload product images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] in (select v.id::text from public.vendors v where v.user_id = auth.uid())
  );

drop policy if exists "Partners update product images" on storage.objects;
create policy "Partners update product images"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] in (select v.id::text from public.vendors v where v.user_id = auth.uid())
  );

drop policy if exists "Partners delete product images" on storage.objects;
create policy "Partners delete product images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] in (select v.id::text from public.vendors v where v.user_id = auth.uid())
  );

drop policy if exists "Anyone can view product images" on storage.objects;
create policy "Anyone can view product images"
  on storage.objects for select
  using (bucket_id = 'product-images');

-- 3) Out of stock = invisible to customers.
-- RESTRICTIVE: applies on top of whatever read policies already exist.
-- A product is readable only if it is in stock, OR the reader owns the store.
-- (The admin dashboard uses the service role, which is not affected.)
drop policy if exists "Hide out-of-stock products from customers" on public.products;
create policy "Hide out-of-stock products from customers"
  on public.products
  as restrictive
  for select
  to anon, authenticated
  using (
    in_stock = true
    or exists (
      select 1
      from public.stores s
      join public.vendors v on v.id = s.vendor_id
      where s.id = products.store_id
        and v.user_id = auth.uid()
    )
  );

-- 4) Check: the rule only works if row level security is on for products.
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.products'::regclass) then
    raise warning 'Row level security is OFF on public.products, so out-of-stock products are still visible. Tell Claude before turning it on.';
  end if;
end $$;
