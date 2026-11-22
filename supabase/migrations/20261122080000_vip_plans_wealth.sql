-- VIP plans and wealth gate (owner, 22 Nov 2026): "VIP prices in diamonds — 1 month, 3 months,
-- 12 months — and level 1–9 you can only buy VIP 1, etc."
--  * vip_shop.plans: the lengths on sale; vip_shop.prices["1"|"3"|"12"]: diamonds per VIP level (null =
--    not on sale). Set by the owner; every price starts null.
--  * vip_shop.min_wealth: the Wealth level needed for each VIP level (VIP 1 at 1, VIP 2 at 10, …).
--    buy_vip refuses with wealth_level_required below it, so the gate can't be skipped from the app.
update public.platform_settings set value = '{
  "plans": [{"months": 1, "days": 30}, {"months": 3, "days": 90}, {"months": 12, "days": 365}],
  "prices": {"1": [null, null, null, null, null, null, null], "3": [null, null, null, null, null, null, null], "12": [null, null, null, null, null, null, null]},
  "min_wealth": [1, 10, 20, 30, 40, 45, 50]
}'::jsonb where key = 'vip_shop';

create or replace function private.wealth_level_of(p_user text)
returns int language sql stable set search_path = ''
as $$
  select private.level_number(private.coins_sent(p_user),
    coalesce((select value -> 'wealth' from public.platform_settings where key = 'levels'), '{}'::jsonb))
$$;

create or replace function private.vip_max_buyable(p_user text)
returns int language sql stable set search_path = ''
as $$
  select count(*)::int from jsonb_array_elements_text(
    coalesce((select value -> 'min_wealth' from public.platform_settings where key = 'vip_shop'), '[]'::jsonb)) t
  where t::int <= private.wealth_level_of(p_user)
$$;

create or replace function public.my_vip()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_level int;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  v_level := private.vip_level_of(uid);
  return jsonb_build_object('level', v_level,
    'expires_at', (select max(expires_at) from public.vip_purchases where user_id = uid and level = v_level and expires_at > now()),
    'shop', coalesce((select value from public.platform_settings where key = 'vip_shop'), '{}'::jsonb),
    'wealth_level', private.wealth_level_of(uid), 'max_buyable', private.vip_max_buyable(uid),
    'sent', private.coins_sent(uid), 'recharged', private.coins_recharged(uid));
end $$;
revoke execute on function public.my_vip() from public, anon;
grant execute on function public.my_vip() to authenticated;

drop function if exists public.buy_vip(int, text);
create or replace function public.buy_vip(p_level int, p_months int, p_idempotency_key text)
returns public.vip_purchases language plpgsql security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_wallet public.wallets;
  v_existing public.vip_purchases;
  v_shop jsonb := coalesce((select value from public.platform_settings where key = 'vip_shop'), '{}'::jsonb);
  v_price bigint;
  v_days int;
  v_from timestamptz;
  v_row public.vip_purchases;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then
    raise exception 'invalid_idempotency_key';
  end if;
  v_wallet := private.lock_wallet(uid);
  select * into v_existing from public.vip_purchases where user_id = uid and idempotency_key = p_idempotency_key;
  if found then return v_existing; end if;

  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
  if v_wallet.frozen then raise exception 'wallet_frozen'; end if;
  if p_level is null or p_level < 1 or p_level > 7 then raise exception 'invalid_level'; end if;
  select (p ->> 'days')::int into v_days from jsonb_array_elements(coalesce(v_shop -> 'plans', '[]'::jsonb)) p
    where (p ->> 'months')::int = p_months;
  if v_days is null or v_days not between 1 and 3650 then raise exception 'not_on_sale'; end if;
  v_price := nullif(v_shop -> 'prices' -> p_months::text ->> (p_level - 1), '')::bigint;
  if v_price is null or v_price <= 0 then raise exception 'not_on_sale'; end if;
  if private.vip_max_buyable(uid) < p_level then raise exception 'wealth_level_required'; end if;
  if v_wallet.coin_balance < v_price then raise exception 'insufficient_coins'; end if;

  select greatest(coalesce(max(expires_at), now()), now()) into v_from
    from public.vip_purchases where user_id = uid and level = p_level and expires_at > now();

  insert into public.vip_purchases (user_id, level, coins, starts_at, expires_at, idempotency_key)
    values (uid, p_level, v_price, now(), v_from + make_interval(days => v_days), p_idempotency_key)
    returning * into v_row;
  perform private.apply_coin_delta(uid, -v_price, 'vip_purchase', 'vip_purchase', v_row.id::text, 'vip:' || v_row.id);
  insert into public.platform_ledger (bucket, unit, amount, ref_type, ref_id)
    values ('vip_sales', 'coins', v_price, 'vip_purchase', v_row.id::text);
  perform private.audit('vip_bought', 'user', uid,
    jsonb_build_object('level', p_level, 'months', p_months, 'coins', v_price, 'expires_at', v_row.expires_at), 'user');
  return v_row;
end $$;
revoke execute on function public.buy_vip(int, int, text) from public, anon;
grant execute on function public.buy_vip(int, int, text) to authenticated;
