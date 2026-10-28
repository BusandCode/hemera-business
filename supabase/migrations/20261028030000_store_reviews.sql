-- =============================================================================
-- Hemera: restaurant reviews (E-Chop)
--
--   • A customer can review a restaurant once per delivered order (1–5 stars + comment).
--     They can change their review later.
--   • Everyone can read reviews and the average rating on the restaurant page.
--   • The restaurant sees its reviews in Hemera Business and can reply once (public).
--   • Hemera can hide a review:  update public.store_reviews set hidden = true where id = '...';
-- Safe to run more than once.
-- =============================================================================

create table if not exists public.store_reviews (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores (id) on delete cascade,
  vendor_id   uuid,
  user_id     uuid not null,
  order_id    uuid not null unique,          -- one review per order
  rating      int  not null check (rating between 1 and 5),
  comment     text check (comment is null or char_length(comment) <= 500),
  author_name text not null default 'Customer',
  reply       text check (reply is null or char_length(reply) <= 500),
  replied_at  timestamptz,
  hidden      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists store_reviews_store_idx on public.store_reviews (store_id, created_at desc);
alter table public.store_reviews enable row level security;

-- Everyone reads visible reviews; a customer also sees their own, a partner all of theirs.
drop policy if exists "Read reviews" on public.store_reviews;
create policy "Read reviews" on public.store_reviews for select to anon, authenticated
  using (not hidden or user_id = auth.uid() or public.hemera_vendor_mine(vendor_id));

revoke all on public.store_reviews from anon, authenticated;
grant select (id, store_id, vendor_id, order_id, rating, comment, author_name, reply, replied_at, hidden, created_at, updated_at)
  on public.store_reviews to anon, authenticated;
-- (user_id is not readable by the app: reviews show the author's first name only.)

-- Customer: write or update the review for one delivered E-Chop order.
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
  v_new    boolean;
  v_text   text := nullif(left(trim(coalesce(p_comment, '')), 500), '');
begin
  if auth.uid() is null then raise exception 'not_signed_in: Sign in to leave a review.'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'bad_rating: Choose between 1 and 5 stars.';
  end if;

  select * into o from public.orders where id = p_order_id and user_id = auth.uid();
  if not found then raise exception 'not_found: Order not found.'; end if;
  if o.order_type <> 'echop' then raise exception 'not_allowed: Only food orders can be reviewed.'; end if;
  if public.hemera_status_rank(o.order_type, o.status) < 6 then
    raise exception 'not_delivered: You can review this order once it has been delivered.';
  end if;

  v_vendor := o.vendor_id;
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

  -- Shown as "Ada O." (first name + initial).
  select coalesce(p.full_name, u.raw_user_meta_data->>'full_name', '') into v_full
    from auth.users u left join public.profiles p on p.id = u.id where u.id = auth.uid();
  v_full := trim(coalesce(v_full, ''));
  v_name := case
    when v_full = '' then 'Customer'
    when position(' ' in v_full) = 0 then initcap(v_full)
    else initcap(split_part(v_full, ' ', 1)) || ' ' || upper(left(split_part(v_full, ' ', array_length(string_to_array(v_full, ' '), 1)), 1)) || '.'
  end;

  insert into public.store_reviews (store_id, vendor_id, user_id, order_id, rating, comment, author_name)
  values (v_store, v_vendor, auth.uid(), o.id, p_rating, v_text, v_name)
  on conflict (order_id) do update
    set rating = excluded.rating, comment = excluded.comment, updated_at = now()
  returning id, (xmax = 0) into v_id, v_new;

  if v_new and v_vendor is not null then
    begin
      insert into public.vendor_notifications (vendor_id, kind, title, body)
      values (v_vendor, 'store', 'New review: ' || p_rating || ' star' || case when p_rating = 1 then '' else 's' end,
        coalesce(v_name || ': "' || left(v_text, 120) || '"', v_name || ' rated your restaurant.'));
    exception when others then null;
    end;
  end if;

  return jsonb_build_object('ok', true, 'id', v_id, 'new', v_new);
end;
$$;
revoke execute on function public.hemera_submit_review(uuid, int, text) from public, anon;
grant execute on function public.hemera_submit_review(uuid, int, text) to authenticated;

-- Partner: reply to a review of their restaurant (shown under the review).
create or replace function public.hemera_reply_review(p_review_id uuid, p_reply text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_text text := nullif(left(trim(coalesce(p_reply, '')), 500), '');
begin
  update public.store_reviews r
     set reply = v_text, replied_at = case when v_text is null then null else now() end, updated_at = now()
   where r.id = p_review_id and public.hemera_vendor_mine(r.vendor_id);
  if not found then raise exception 'not_found: Review not found.'; end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.hemera_reply_review(uuid, text) from public, anon;
grant execute on function public.hemera_reply_review(uuid, text) to authenticated;

-- Average rating and number of reviews per restaurant.
create or replace function public.hemera_store_ratings()
returns table (store_id uuid, rating numeric, reviews int)
language sql
stable
security definer
set search_path = public
as $$
  select r.store_id, round(avg(r.rating)::numeric, 1), count(*)::int
    from public.store_reviews r
   where not r.hidden
   group by r.store_id;
$$;
grant execute on function public.hemera_store_ratings() to anon, authenticated;

notify pgrst, 'reload schema';
