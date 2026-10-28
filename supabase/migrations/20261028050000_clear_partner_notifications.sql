-- =============================================================================
-- Hemera Business: "Clear" on the Notifications screen deletes the partner's own notifications.
-- Safe to run more than once.
-- =============================================================================
create or replace function public.hemera_clear_my_notifications()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  delete from public.vendor_notifications vn
   using public.vendors v
   where v.id = vn.vendor_id and v.user_id = auth.uid();
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.hemera_clear_my_notifications() from public, anon;
grant execute on function public.hemera_clear_my_notifications() to authenticated;
notify pgrst, 'reload schema';
