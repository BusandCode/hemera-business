-- =============================================================================
-- Hemera: tell the partner when a product goes to Hemera for review.
-- Sends an in-app notification + push ("Product sent for review") when a partner adds a
-- product, or changes its name, photo, description or category. Safe to run more than once.
-- =============================================================================
create or replace function public.products_review_submitted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_vendor uuid;
begin
  if new.review_status <> 'pending' then return new; end if;
  if tg_op = 'UPDATE' and old.review_status = 'pending' then return new; end if;
  begin
    select s.vendor_id into v_vendor from public.stores s where s.id = new.store_id;
    if v_vendor is not null then
      insert into public.vendor_notifications (vendor_id, kind, title, body)
      values (v_vendor, 'store',
        case when tg_op = 'INSERT' then 'Product sent for review' else 'Product sent for review again' end,
        'Hemera will review "' || new.name || '" before customers can see it. '
        || 'This usually takes a few hours. We''ll notify you once it''s approved.');
    end if;
  exception when others then
    raise warning 'review notice failed for %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists products_review_submitted_trg on public.products;
create trigger products_review_submitted_trg
  after insert or update on public.products
  for each row execute function public.products_review_submitted();

-- Products waiting for review right now (approve them in admin → Product Review).
select s.name as restaurant, p.name as product, p.review_status, p.review_submitted_at
  from public.products p join public.stores s on s.id = p.store_id
 where p.review_status <> 'approved'
 order by p.review_submitted_at nulls last;
