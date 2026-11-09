-- =============================================================================
-- Hemera Business: new-order alerts use the "new_orders_v2" sound channel (made by the new app build
-- that contains the order sound), so the alert sounds even when the app is closed.
-- Phones without that channel yet still get the alert with their normal sound. Safe to run more than once.
-- =============================================================================
create or replace function public.hemera_push_partner(
  p_vendor uuid, p_title text, p_body text, p_kind text default 'order', p_data jsonb default '{}'::jsonb
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user    uuid;
  v_tok     text;
  v_n       int := 0;
  v_set     jsonb;
  v_kind    text := lower(coalesce(p_kind, 'order'));
  v_channel text;
begin
  if p_vendor is null then return 0; end if;
  select user_id into v_user from public.vendors where id = p_vendor;

  -- The partner's own settings (Notification settings screen in Hemera Business).
  if to_regclass('public.vendor_notification_settings') is not null then
    execute 'select to_jsonb(s) from public.vendor_notification_settings s where s.vendor_id = $1 limit 1'
      into v_set using p_vendor;
    if v_set is not null then
      if (v_set->>'push_enabled') = 'false' then return 0; end if;
      if v_kind = 'order'  and (v_set->>'order_updates')  = 'false' then return 0; end if;
      if v_kind = 'payout' and (v_set->>'payout_updates') = 'false' then return 0; end if;
      if v_kind = 'store'  and (v_set->>'store_updates')  = 'false' then return 0; end if;
    end if;
  end if;

  v_channel := case when v_kind = 'order' then 'new_orders_v2' else 'default' end;

  for v_tok in
    select distinct expo_push_token from public.partner_push_tokens
     where vendor_id = p_vendor or (v_user is not null and user_id = v_user)
  loop
    perform net.http_post(
      url     := 'https://exp.host/--/api/v2/push/send',
      body    := jsonb_build_object(
                   'to', v_tok, 'title', p_title, 'body', p_body,
                   'sound', case when v_kind = 'order' then 'new_order.wav' else 'default' end,
                   'priority', 'high', 'channelId', v_channel,
                   'data', coalesce(p_data, '{}'::jsonb) || jsonb_build_object('kind', v_kind)),
      headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json')
    );
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

revoke execute on function public.hemera_push_partner(uuid, text, text, text, jsonb) from public, anon, authenticated;

select 'order alerts use new_orders_v2' as status;
