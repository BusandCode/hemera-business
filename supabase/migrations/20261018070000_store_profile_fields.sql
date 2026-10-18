-- Store profile fields shown on the restaurant page in the customer app:
--   cuisines    → the cuisine chip, e.g. "Nigerian · Rice · Grills"
--   price_level → the price chip: ₦ (budget), ₦₦ (mid-range), ₦₦₦ (premium)
-- The logo (logo_url) already exists; partners can now upload it from Hemera Business.
--
-- Run this BEFORE updating the apps: they read these columns.
-- Safe to run more than once.

alter table public.stores add column if not exists cuisines    text[] not null default '{}';
alter table public.stores add column if not exists price_level text   not null default '₦';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'stores_price_level_check') then
    alter table public.stores
      add constraint stores_price_level_check check (price_level in ('₦', '₦₦', '₦₦₦'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'stores_cuisines_max') then
    alter table public.stores
      add constraint stores_cuisines_max check (coalesce(array_length(cuisines, 1), 0) <= 4);
  end if;
end $$;
