-- VIP levels (owner's VIP/SVIP page, 22 Nov 2026): VIP 1–7 come from the coins a person has recharged
-- (bought in the app or from an official reseller, minus refunds and chargebacks); SVIP 1–7 come from
-- coins sent in gifts. The VIP thresholds start the same as SVIP's until the owner sets their own in
-- platform_settings.vip_levels. The old monthly VIP membership is no longer offered in the app.
insert into public.platform_settings (key, value)
values ('vip_levels', '[20000, 40000, 60000, 80000, 100000, 120000, 140000]')
on conflict (key) do nothing;

create or replace function private.coins_recharged(p_user text)
returns bigint language sql stable set search_path = ''
as $$
  select greatest(0, coalesce(sum(delta), 0))::bigint from public.coin_transactions
  where user_id = p_user and kind in ('purchase', 'reseller', 'refund', 'chargeback')
$$;

create or replace function private.level_for(p_amount bigint, p_key text)
returns int language sql stable set search_path = ''
as $$
  select count(*)::int from jsonb_array_elements_text(
    coalesce((select value from public.platform_settings where key = p_key), '[]'::jsonb)) t
  where t::bigint <= coalesce(p_amount, 0)
$$;

-- Anyone's VIP level (for badges); only the level, never the amount.
create or replace function public.vip_level(p_user text)
returns int language sql stable security definer set search_path = ''
as $$ select private.level_for(private.coins_recharged(p_user), 'vip_levels') $$;
revoke execute on function public.vip_level(text) from public, anon;
grant execute on function public.vip_level(text) to authenticated;

-- Your own VIP progress, shaped like my_svip(), plus coins sent and recharged for the page.
create or replace function public.my_vip_level()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_rech bigint;
  v_levels jsonb := coalesce((select value from public.platform_settings where key = 'vip_levels'), '[]'::jsonb);
  v_level int;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  v_rech := private.coins_recharged(uid);
  v_level := private.level_for(v_rech, 'vip_levels');
  return jsonb_build_object('level', v_level, 'recharged', v_rech, 'sent', private.coins_sent(uid), 'levels', v_levels,
    'next_at', case when v_level < jsonb_array_length(v_levels) then (v_levels ->> v_level)::bigint end);
end $$;
revoke execute on function public.my_vip_level() from public, anon;
grant execute on function public.my_vip_level() to authenticated;
