-- Store cover photo (the background image at the top of the restaurant page in the
-- customer app). Partners upload it from Hemera Business; the admin sees it on the
-- partner's Store tab.
--
-- Files go in the existing public `product-images` bucket, in the partner's own folder
-- (<vendor id>/store-cover-...), so the upload rules from
-- 20261018013000_product_images_and_stock.sql already cover it.
--
-- Run this BEFORE updating the apps: they read this column.
-- Safe to run more than once.

alter table public.stores add column if not exists cover_url text;

comment on column public.stores.cover_url is
  'Public URL of the store cover photo shown at the top of the restaurant page in the customer app.';
