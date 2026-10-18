-- Preparation time per product (minutes), set by the partner in Hemera Business.
-- The customer app shows it as the estimated time. Safe to run more than once.
alter table public.products add column if not exists eta_minutes integer;

alter table public.products drop constraint if exists products_eta_minutes_range;
alter table public.products
  add constraint products_eta_minutes_range
  check (eta_minutes is null or eta_minutes between 1 and 240);
