-- =============================================================================
-- Hemera: ratings & reviews v2 — restaurants (E-Chop) AND laundry partners (E-Wash)
--
--   • A customer can rate a partner once per DELIVERED order (1–5 stars + optional comment).
--     Pending / in-progress / cancelled orders can't be reviewed. One review per order, final
--     (it can't be changed or sent twice). Only the customer who placed the order can review it.
--   • E-Chop reviews belong to the restaurant (store); E-Wash reviews belong to the laundry partner.
--   • Ratings = the average of all visible star ratings, counted separately for restaurants and laundries,
--     straight from the saved reviews (nothing hard-coded). New reviews count immediately.
--   • The partner gets a notification and can reply (Hemera Business → Customer reviews).
-- Needs 20261028030000_store_reviews.sql first. Safe to run more than once.
-- =============================================================================

alter table public.store_reviews alter column store_id drop not null;
alter table public.store_reviews add column if not exists service text not null default 'echop';
do $$
begin
  alter table public.store_reviews add constraint store_reviews_service_valid check (service in ('echop', 'ewash'));
exception when duplicate_object then null;
end $$;
do $$
begin
  alter table public.store_reviews add constraint store_reviews_target_valid
    check ((service = 'echop' and store_id is not null) or (service = 'ewash' and vendor_id is not null));
exception when duplicate_object then null;
end $$;
create index if not exists store_reviews_vendor_idx on public.store_reviews (vendor_id, created_at desc);

grant select (service) on public.store_reviews to anon, authenticated;

-- Delivered = the last step of each flow (E-Chop: delivered/completed; E-Wash: delivered/completed).
create or replace function public.hemera_order_delivered(p_type text, p_status text)
returns boolean language sql immutable as $$
  select case
    when p_type = 'echop' then public.hemera_status_rank(p_type, p_status) >= 6
    when p_type = 'ewash' then public.hemera_status_rank(p_type, p_status) >= 7
    else false end;
$$;

-- Customer: rate one delivered E-Chop or E-Wash order. Once only.
create or replace function public.hemera_submit_review(p_order_id uuid, p_rating int, p_comment text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  o        record;
  v_store  uuid;
  v_vendor uuid;
  v_name   text;
  v_full   text;
  v_id     uuid;
  v_text   text := nullif(left(trim(coalesce(p_comment, '')), 500), '');
begin
  if auth.uid() is null then raise exception 'not_signed_in: Sign in to leave a review.'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'bad_rating: Tap a star to choose your rating.';
  end if;

  select * into o from public.orders where id = p_order_id and user_id = auth.uid();
  if not found then raise exception 'not_found: Order not found.'; end if;
  if o.order_type not in ('echop', 'ewash') then
    raise exception 'not_allowed: This order can''t be reviewed.';
  end if;
  if public.hemera_status_dead(o.status) or not public.hemera_order_delivered(o.order_type, o.status) then
    raise exception 'not_delivered: You can rate this order once it has been delivered.';
  end if;
  if exists (select 1 from public.store_reviews where order_id = o.id) then
    raise exception 'already_reviewed: You have already reviewed this order.';
  end if;

  v_vendor := o.vendor_id;
  if o.order_type = 'echop' then
    begin
      v_store := nullif(o.metadata->>'store_id', '')::uuid;
    exception when others then v_store := null;
    end;
    if v_store is null and v_vendor is not null then
      select id into v_store from public.stores where vendor_id = v_vendor
        order by (deleted_at is null) desc, created_at desc limit 1;
    end if;
    if v_store is null then raise exception 'not_found: We could not find the restaurant for this order.'; end if;
    if v_vendor is null then select vendor_id into v_vendor from public.stores where id = v_store; end if;
  else
    if v_vendor is null then raise exception 'not_found: We could not find the laundry partner for this order.'; end if;
    v_store := null;
  end if;

  -- Shown as "Ada O." (first name + initial).
  select coalesce(p.full_name, u.raw_user_meta_data->>'full_name', '') into v_full
    from auth.users u left join public.profiles p on p.id = u.id where u.id = auth.uid();
  v_full := trim(coalesce(v_full, ''));
  v_name := case
    when v_full = '' then 'Customer'
    when position(' ' in v_full) = 0 then initcap(v_full)
    else initcap(split_part(v_full, ' ', 1)) || ' ' || upper(left(split_part(v_full, ' ', array_length(string_to_array(v_full, ' '), 1)), 1)) || '.'
  end;

  begin
    insert into public.store_reviews (store_id, vendor_id, user_id, order_id, rating, comment, author_name, service)
    values (v_store, v_vendor, auth.uid(), o.id, p_rating, v_text, v_name, o.order_type)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'already_reviewed: You have already reviewed this order.';
  end;

  if v_vendor is not null then
    begin
      insert into public.vendor_notifications (vendor_id, kind, title, body)
      values (v_vendor, case when o.order_type = 'echop' then 'store' else 'system' end,
        'New review: ' || p_rating || ' star' || case when p_rating = 1 then '' else 's' end,
        coalesce(v_name || ': "' || left(v_text, 120) || '"',
                 v_name || case when o.order_type = 'echop' then ' rated your restaurant.' else ' rated your laundry service.' end));
    exception when others then null;
    end;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;
revoke execute on function public.hemera_submit_review(uuid, int, text) from public, anon;
grant execute on function public.hemera_submit_review(uuid, int, text) to authenticated;

-- Customers can't change a review any more (one final review per order). Admin still can (hide).
-- Partners reply through hemera_reply_review (security definer), so no app UPDATE is needed.
revoke update on public.store_reviews from anon, authenticated;

-- Restaurant ratings (E-Chop): average + number of reviews per restaurant.
create or replace function public.hemera_store_ratings()
returns table (store_id uuid, rating numeric, reviews int)
language sql
stable
security definer
set search_path = public
as $$
  select r.store_id, round(avg(r.rating)::numeric, 1), count(*)::int
    from public.store_reviews r
   where not r.hidden and r.service = 'echop' and r.store_id is not null
   group by r.store_id;
$$;
grant execute on function public.hemera_store_ratings() to anon, authenticated;

-- Partner ratings, kept apart by service: E-Chop (restaurant) and E-Wash (laundry).
create or replace function public.hemera_partner_ratings(p_service text default null)
returns table (vendor_id uuid, service text, rating numeric, reviews int)
language sql
stable
security definer
set search_path = public
as $$
  select r.vendor_id, r.service, round(avg(r.rating)::numeric, 1), count(*)::int
    from public.store_reviews r
   where not r.hidden and r.vendor_id is not null
     and (p_service is null or r.service = p_service)
   group by r.vendor_id, r.service;
$$;
grant execute on function public.hemera_partner_ratings(text) to anon, authenticated;

-- The customer's own reviews for a list of orders (Order History: "Rate now" / "Reviewed").
create or replace function public.hemera_my_reviews(p_order_ids uuid[])
returns table (order_id uuid, rating int, comment text, reply text, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select r.order_id, r.rating, r.comment, r.reply, r.created_at
    from public.store_reviews r
   where r.user_id = auth.uid() and r.order_id = any(coalesce(p_order_ids, '{}'));
$$;
revoke execute on function public.hemera_my_reviews(uuid[]) from public, anon;
grant execute on function public.hemera_my_reviews(uuid[]) to authenticated;

notify pgrst, 'reload schema';

select 'reviews v2 ready' as status,
       (select count(*) from public.store_reviews where service = 'echop') as restaurant_reviews,
       (select count(*) from public.store_reviews where service = 'ewash') as laundry_reviews;
