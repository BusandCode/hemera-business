-- =============================================================================
-- Hemera: live updates. Lets the apps hear about changes as they happen (orders, products,
-- stores, reviews, notifications, payouts, partner status), so screens refresh by themselves.
-- Each app only receives changes to rows it is allowed to read. Safe to run more than once.
-- =============================================================================
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'supabase_realtime publication not found; skipping.';
    return;
  end if;
  foreach t in array array['orders', 'products', 'stores', 'store_reviews', 'vendor_notifications',
                           'vendor_payouts', 'vendors', 'notifications', 'wallets'] loop
    if to_regclass('public.' || t) is not null and not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
      raise notice 'live updates on for %', t;
    end if;
  end loop;
end $$;

select tablename as live_updates_on from pg_publication_tables
 where pubname = 'supabase_realtime' and schemaname = 'public' order by 1;
