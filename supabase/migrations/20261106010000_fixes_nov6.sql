-- =============================================================================
-- Hemera fixes (Nov 6)
--   1) Partners can ACCEPT orders again. The guard that stops partners editing an order also
--      blocked Hemera's own accept step (accept_ewash_order sets the laundry on the order), so
--      accepting failed while rejecting worked. The guard now checks only what the partner sends
--      from the app; Hemera's own database steps are trusted. Partners still can't change the
--      customer, price, items or owner of an order.
--   2) E-Chop: push + in-app message when a restaurant starts Preparing.
--   3) Verify Business: NIN and TIN are document uploads only (photo or PDF); no number needed.
--   4) Our Products: delivery fee ₦2,100 (admin can change it: Pricing → Our Products).
--      It is added to the amount to transfer and saved on the order.
-- Needs 20261105030000_fixes_nov5.sql. Safe to run more than once.
-- =============================================================================

-- ---------------------------------------------------------------- 1) accept works
create or replace function public.orders_guard_vendor_update()
returns trigger
language plpgsql
as $$
declare
  v_me     uuid;
  v_status text;
begin
  -- Hemera's own database steps (accept_ewash_order, release, timers, payouts …) run as the
  -- database owner, not as the app user. Only direct changes from the partner app are checked.
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if auth.role() = 'service_role' then return new; end if;
  v_me := public.current_vendor_id();
  if v_me is null then return new; end if;

  select status into v_status from public.vendors where id = v_me;
  if v_status is distinct from 'active' then raise exception 'vendor_not_active'; end if;

  if new.user_id is distinct from old.user_id
     or new.order_type is distinct from old.order_type
     or new.total_kobo is distinct from old.total_kobo then
    raise exception 'vendor_cannot_modify_order';
  end if;

  -- A laundry taking a new E-Wash request (nobody owns it yet) or giving back its own.
  if old.order_type = 'ewash'
     and ((old.vendor_id is null and new.vendor_id = v_me) or (old.vendor_id = v_me and new.vendor_id is null)) then
    return new;
  end if;

  if new.metadata is distinct from old.metadata or new.vendor_id is distinct from old.vendor_id then
    raise exception 'vendor_cannot_modify_order';
  end if;
  return new;
end;
$$;

drop trigger if exists orders_guard_vendor_update on public.orders;
drop trigger if exists a00_orders_guard_vendor_update on public.orders;
create trigger a00_orders_guard_vendor_update
  before update on public.orders
  for each row execute function public.orders_guard_vendor_update();

-- ---------------------------------------------------------------- 2) Preparing push
-- Checkout orders only sent "accepted", "ready" and "on the way". Now "Preparing" too, once per
-- restaurant (single older orders already get it from orders_customer_updates).
create or replace function public.orders_echop_preparing_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref   text := coalesce(new.metadata->>'checkout_ref', new.metadata->>'ref', left(new.id::text, 8));
  v_store text := nullif(new.metadata->>'store_name', '');
begin
  if new.order_type <> 'echop' or new.user_id is null or new.checkout_id is null then return null; end if;
  if new.status is not distinct from old.status then return null; end if;
  if public.hemera_status_rank('echop', new.status) <> 2 or public.hemera_status_rank('echop', old.status) >= 2 then
    return null;
  end if;
  begin
    perform public.hemera_notify('order:' || new.id || ':preparing', 'customer', 'order_step',
      'Preparing your food',
      coalesce(v_store, 'The restaurant') || ' is now preparing your order #' || v_ref || '.',
      new.user_id, null, new.checkout_id, new.id, 'normal',
      jsonb_build_object('order_id', new.id, 'ref', coalesce(new.metadata->>'ref', v_ref), 'order_type', 'echop',
                         'checkout_ref', new.metadata->>'checkout_ref'));
  exception when others then
    raise warning 'preparing message failed for %: %', new.id, sqlerrm;   -- never block the status change
  end;
  return null;
end;
$$;
drop trigger if exists orders_echop_preparing_push_trg on public.orders;
create trigger orders_echop_preparing_push_trg
  after update of status on public.orders
  for each row execute function public.orders_echop_preparing_push();

-- ---------------------------------------------------------------- 3) documents only
-- Same as before, without the NIN / TIN number check.
create or replace function public.hemera_submit_verification(p_docs jsonb, p_is_student boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v       public.vendors%rowtype;
  d       jsonb;
  t       text;
  cur     public.partner_documents%rowtype;
  needed  text[];
  student boolean;
begin
  select * into v from public.vendors where user_id = auth.uid() and deleted_at is null;
  if not found then raise exception 'not_found: Partner account not found.'; end if;
  if v.verification_status = 'approved' then raise exception 'approved: Your business is already verified.'; end if;

  student := case when lower(coalesce(v.category, '')) like '%wash%' then coalesce(p_is_student, false) else false end;
  if student is distinct from v.is_student
     and exists (select 1 from public.partner_documents where vendor_id = v.id and status = 'verified') then
    student := v.is_student;
  end if;
  needed := public.hemera_required_documents(v.category, student);

  for d in select * from jsonb_array_elements(coalesce(p_docs, '[]'::jsonb)) loop
    t := d->>'type';
    if t is null or not (t = any (needed)) then continue; end if;
    if coalesce(d->>'path', '') not like v.id::text || '/%' then
      raise exception 'bad_file: A document was not uploaded correctly. Please try again.';
    end if;
    select * into cur from public.partner_documents where vendor_id = v.id and doc_type = t;
    if found and cur.status = 'verified' then continue; end if;   -- verified documents stay
    insert into public.partner_documents (vendor_id, doc_type, file_path, doc_number, status)
    values (v.id, t, d->>'path', nullif(trim(coalesce(d->>'number', '')), ''), 'pending')
    on conflict (vendor_id, doc_type) do update
      set file_path = excluded.file_path, doc_number = excluded.doc_number, status = 'pending',
          reject_reason = null, reviewed_at = null, reviewed_by = null, created_at = now();
  end loop;

  foreach t in array needed loop
    if not exists (select 1 from public.partner_documents where vendor_id = v.id and doc_type = t and status <> 'rejected') then
      raise exception 'missing: Please add your %.', public.hemera_document_label(t);
    end if;
  end loop;

  update public.vendors
     set is_student = student, verification_submitted_at = now()
   where id = v.id;
  perform public.hemera_refresh_verification(v.id);
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.hemera_submit_verification(jsonb, boolean) from public, anon;
grant execute on function public.hemera_submit_verification(jsonb, boolean) to authenticated;

-- PDFs are allowed in the documents folder (if the bucket limits file types).
update storage.buckets
   set allowed_mime_types = array(select distinct unnest(allowed_mime_types || array['application/pdf']))
 where id = 'partner-docs' and allowed_mime_types is not null and not ('application/pdf' = any (allowed_mime_types));

-- ---------------------------------------------------------------- 4) Our Products delivery fee
do $$
begin
  insert into public.pricing_settings (key, value) values ('shop_delivery_fee', '2100');
exception when unique_violation then null;
          when others then raise notice 'Could not add shop_delivery_fee to pricing_settings: %', sqlerrm;
end $$;

-- The fee in kobo (what the app shows and adds).
create or replace function public.hemera_shop_delivery_fee()
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select (greatest(public.hemera_pricing('shop_delivery_fee', 2100), 0) * 100)::bigint;
$$;
grant execute on function public.hemera_shop_delivery_fee() to anon, authenticated;

alter table public.shop_pending add column if not exists delivery_fee_kobo bigint not null default 0;

-- Customer: save the cart for this transfer. amount_kobo = items + delivery fee.
create or replace function public.hemera_shop_save_pending(p_tx_ref text, p_items jsonb, p_address text, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid := auth.uid(); priced jsonb; cur public.shop_pending%rowtype; v_fee bigint := public.hemera_shop_delivery_fee();
begin
  if uid is null then raise exception 'not_authenticated: Please sign in again.'; end if;
  if coalesce(trim(p_tx_ref), '') = '' then raise exception 'bad_ref: Missing payment reference.'; end if;
  if coalesce(trim(p_address), '') = '' then raise exception 'address_required: Add a delivery address.'; end if;
  select * into cur from public.shop_pending where tx_ref = p_tx_ref;
  if found then
    if cur.user_id <> uid then raise exception 'bad_ref: This payment belongs to another account.'; end if;
    return jsonb_build_object('ok', true, 'total_kobo', cur.amount_kobo, 'delivery_fee_kobo', cur.delivery_fee_kobo, 'already', true);
  end if;
  priced := public.hemera_shop_price(p_items);
  insert into public.shop_pending (tx_ref, user_id, items, item_count, amount_kobo, delivery_fee_kobo, address, notes)
  values (p_tx_ref, uid, priced->'lines', (priced->>'item_count')::int, (priced->>'total_kobo')::bigint + v_fee, v_fee,
          trim(p_address), nullif(trim(coalesce(p_notes, '')), ''));
  return jsonb_build_object('ok', true, 'total_kobo', (priced->>'total_kobo')::bigint + v_fee, 'delivery_fee_kobo', v_fee);
end;
$$;
revoke execute on function public.hemera_shop_save_pending(text, jsonb, text, text) from public, anon;
grant execute on function public.hemera_shop_save_pending(text, jsonb, text, text) to authenticated;

-- Makes the order for a paid transfer (now records the delivery fee). One order per payment.
create or replace function public.hemera_shop_finalize(p_tx_ref text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p   public.shop_pending%rowtype;
  w   public.wallet_transactions%rowtype;
  o   public.shop_orders%rowtype;
  l   jsonb;
  v_ref text;
  v_fee bigint;
begin
  select * into o from public.shop_orders where payment_ref = p_tx_ref;
  if found then return jsonb_build_object('ok', true, 'order_id', o.id, 'ref', o.ref, 'already', true, 'title', public.hemera_shop_title(o.items)); end if;

  select * into p from public.shop_pending where tx_ref = p_tx_ref for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'Order details are missing.'); end if;

  select * into w from public.wallet_transactions where tx_ref = p_tx_ref limit 1;
  if not found or not public.hemera_is_paid_status(w.status) then
    return jsonb_build_object('ok', false, 'error', 'payment_not_received');
  end if;
  if w.user_id is distinct from p.user_id
     or coalesce(w.type, 'credit') <> 'credit'
     or (w.purpose is not null and w.purpose <> 'shop')
     or coalesce(w.amount_kobo, 0) < p.amount_kobo then
    update public.shop_pending set status = 'failed', error = 'payment does not match the order', updated_at = now() where tx_ref = p_tx_ref;
    return jsonb_build_object('ok', false, 'error', 'payment_not_verified');
  end if;

  loop
    v_ref := 'SHP-' || floor(100000 + random() * 900000)::int;
    exit when not exists (select 1 from public.shop_orders where ref = v_ref);
  end loop;

  v_fee := least(greatest(coalesce(p.delivery_fee_kobo, 0), 0), p.amount_kobo);
  insert into public.shop_orders (ref, user_id, status, items, item_count, subtotal_kobo, delivery_fee_kobo, total_kobo,
                                  address, notes, payment_ref)
  values (v_ref, p.user_id, 'paid', p.items, p.item_count, p.amount_kobo - v_fee, v_fee, p.amount_kobo, p.address, p.notes, p_tx_ref)
  returning * into o;

  for l in select * from jsonb_array_elements(p.items) loop
    update public.shop_products
       set stock_qty = greatest(stock_qty - (l->>'qty')::int, 0),
           in_stock = (stock_qty - (l->>'qty')::int) > 0
     where id = (l->>'id')::uuid and stock_qty is not null;
  end loop;

  update public.shop_pending set status = 'done', order_id = o.id, error = null, updated_at = now() where tx_ref = p_tx_ref;

  begin
    update public.wallet_transactions set title = public.hemera_shop_title(p.items) where tx_ref = p_tx_ref;
  exception when others then null;
  end;
  begin
    insert into public.notifications (user_id, category, title, body, data)
    values (p.user_id, 'order_updates', 'Order placed: #' || v_ref,
            'Thanks! Your Our Products order (' || p.item_count || ' item' || case when p.item_count = 1 then '' else 's' end
            || ', ₦' || to_char(p.amount_kobo / 100.0, 'FM999,999,990') || ' with delivery) is paid. We''ll let you know when it''s on the way.',
            jsonb_build_object('shop_order_id', o.id, 'ref', v_ref));
  exception when others then raise warning 'shop order notice failed: %', sqlerrm;
  end;
  return jsonb_build_object('ok', true, 'order_id', o.id, 'ref', v_ref, 'title', public.hemera_shop_title(p.items));
end;
$$;
revoke execute on function public.hemera_shop_finalize(text) from public, anon, authenticated;

notify pgrst, 'reload schema';

-- Check (send me this if something still looks wrong).
select 'nov 6 fixes ready' as status,
       exists (select 1 from pg_trigger where tgname = 'a00_orders_guard_vendor_update') as accept_fix,
       exists (select 1 from pg_trigger where tgname = 'orders_echop_preparing_push_trg') as preparing_push,
       exists (select 1 from pg_proc where proname = 'hemera_track_order') as track_order_email_check,
       exists (select 1 from pg_proc where proname = 'hemera_order_partner') as order_partner,
       public.hemera_shop_delivery_fee() / 100 as shop_delivery_fee_naira;
