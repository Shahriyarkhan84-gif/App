-- VIP is bought, SVIP is earned (owner, 22 Nov 2026): "user buy VIP, but SVIP they need to recharge
-- diamonds or send diamonds".
--  * VIP 1–7: bought with diamonds from the wallet, for a number of days. Prices and days live in
--    platform_settings.vip_shop and are set by the owner; a level with no price is not on sale.
--    buy_vip() locks the wallet, dedupes on the buyer's key, debits through apply_coin_delta and books
--    the coins to the platform ledger in one transaction. Your VIP level is the highest level you hold
--    that hasn't expired.
--  * SVIP 1–7: the higher of the level reached by diamonds recharged and the level reached by diamonds
--    sent in gifts (either way counts), on the svip_levels thresholds.
insert into public.platform_settings (key, value)
values ('vip_shop', '{"days": 30, "prices": [null, null, null, null, null, null, null]}')
on conflict (key) do nothing;
delete from public.platform_settings where key = 'vip_levels';

alter table public.coin_transactions drop constraint if exists coin_transactions_kind_check;
alter table public.coin_transactions add constraint coin_transactions_kind_check
  check (kind in ('purchase', 'gift_sent', 'refund', 'chargeback', 'adjustment', 'frame_purchase', 'promotion', 'reseller', 'agency',
                  'game_bet', 'game_win', 'vip_purchase'));

create table if not exists public.vip_purchases (
  id bigint generated always as identity primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  level int not null check (level between 1 and 7),
  coins bigint not null check (coins > 0),
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);
create index if not exists vip_purchases_user_idx on public.vip_purchases (user_id, expires_at desc);
alter table public.vip_purchases enable row level security;
revoke all on public.vip_purchases from anon, authenticated;
grant select on public.vip_purchases to authenticated;
drop policy if exists "own vip purchases" on public.vip_purchases;
create policy "own vip purchases" on public.vip_purchases for select to authenticated
  using (user_id = (select public.requesting_user_id()) or (select public.is_platform_admin()));

create or replace function private.vip_level_of(p_user text)
returns int language sql stable set search_path = ''
as $$ select coalesce(max(level), 0) from public.vip_purchases where user_id = p_user and expires_at > now() $$;

create or replace function private.svip_level_of(p_user text)
returns int language sql stable set search_path = ''
as $$ select greatest(private.svip_level_for(private.coins_sent(p_user)), private.svip_level_for(private.coins_recharged(p_user))) $$;

create or replace function public.vip_level(p_user text)
returns int language sql stable security definer set search_path = ''
as $$ select private.vip_level_of(p_user) $$;
revoke execute on function public.vip_level(text) from public, anon;
grant execute on function public.vip_level(text) to authenticated;

create or replace function public.svip_level(p_user text)
returns int language sql stable security definer set search_path = ''
as $$ select private.svip_level_of(p_user) $$;
revoke execute on function public.svip_level(text) from public, anon;
grant execute on function public.svip_level(text) to authenticated;

-- SVIP progress: whichever of recharged / sent is further along decides the level and the next target.
create or replace function public.my_svip()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_sent bigint; v_rech bigint; v_best bigint; v_level int;
  v_levels jsonb := coalesce((select value from public.platform_settings where key = 'svip_levels'), '[]'::jsonb);
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  v_sent := private.coins_sent(uid);
  v_rech := private.coins_recharged(uid);
  v_best := greatest(v_sent, v_rech);
  v_level := private.svip_level_for(v_best);
  return jsonb_build_object('level', v_level, 'sent', v_sent, 'recharged', v_rech, 'progress', v_best, 'levels', v_levels,
    'next_at', case when v_level < jsonb_array_length(v_levels) then (v_levels ->> v_level)::bigint end);
end $$;
revoke execute on function public.my_svip() from public, anon;
grant execute on function public.my_svip() to authenticated;

-- Your VIP: level, when it ends, the shop (prices, days) and your totals for the page.
drop function if exists public.my_vip_level();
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
    'sent', private.coins_sent(uid), 'recharged', private.coins_recharged(uid));
end $$;
revoke execute on function public.my_vip() from public, anon;
grant execute on function public.my_vip() to authenticated;

-- Buy (or extend) a VIP level with diamonds. A retry with the same key returns the first purchase and
-- charges nothing. Buying the level you already hold adds the days to what is left.
create or replace function public.buy_vip(p_level int, p_idempotency_key text)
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
  v_price := nullif(v_shop -> 'prices' ->> (p_level - 1), '')::bigint;
  if v_price is null or v_price <= 0 then raise exception 'not_on_sale'; end if;
  v_days := coalesce((v_shop ->> 'days')::int, 30);
  if v_days not between 1 and 3650 then raise exception 'not_on_sale'; end if;
  if v_wallet.coin_balance < v_price then raise exception 'insufficient_coins'; end if;

  select greatest(coalesce(max(expires_at), now()), now()) into v_from
    from public.vip_purchases where user_id = uid and level = p_level and expires_at > now();

  insert into public.vip_purchases (user_id, level, coins, starts_at, expires_at, idempotency_key)
    values (uid, p_level, v_price, now(), v_from + make_interval(days => v_days), p_idempotency_key)
    returning * into v_row;
  perform private.apply_coin_delta(uid, -v_price, 'vip_purchase', 'vip_purchase', v_row.id::text, 'vip:' || v_row.id);
  insert into public.platform_ledger (bucket, unit, amount, ref_type, ref_id)
    values ('vip_sales', 'coins', v_price, 'vip_purchase', v_row.id::text);
  perform private.audit('vip_bought', 'user', uid, jsonb_build_object('level', p_level, 'coins', v_price, 'expires_at', v_row.expires_at), 'user');
  return v_row;
end $$;
revoke execute on function public.buy_vip(int, text) from public, anon;
grant execute on function public.buy_vip(int, text) to authenticated;

-- The SVIP frame lock uses the new SVIP rule.
create or replace function public.buy_frame(p_frame_id text, p_idempotency_key text)
returns public.frame_purchases language plpgsql security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_wallet public.wallets;
  v_existing public.frame_purchases;
  v_frame public.frame_catalog;
  v_owned public.user_frames;
  v_expires timestamptz;
  v_row public.frame_purchases;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then
    raise exception 'invalid_idempotency_key';
  end if;
  v_wallet := private.lock_wallet(uid);
  select * into v_existing from public.frame_purchases where user_id = uid and idempotency_key = p_idempotency_key;
  if found then return v_existing; end if;
  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
  if v_wallet.frozen then raise exception 'wallet_frozen'; end if;
  select * into v_frame from public.frame_catalog where id = p_frame_id and active;
  if not found then raise exception 'invalid_frame'; end if;
  if v_frame.min_svip > 0 and private.svip_level_of(uid) < v_frame.min_svip then raise exception 'svip_required'; end if;
  select * into v_owned from public.user_frames where user_id = uid and frame_id = p_frame_id for update;
  if found and v_owned.expires_at is null then raise exception 'already_owned'; end if;
  if v_wallet.coin_balance < v_frame.coin_price then raise exception 'insufficient_coins'; end if;
  v_expires := case when v_frame.duration_days is null then null
                    else greatest(coalesce(v_owned.expires_at, now()), now()) + make_interval(days => v_frame.duration_days) end;
  insert into public.frame_purchases (user_id, frame_id, coins, expires_at, idempotency_key)
    values (uid, p_frame_id, v_frame.coin_price, v_expires, p_idempotency_key) returning * into v_row;
  perform private.apply_coin_delta(uid, -v_frame.coin_price::bigint, 'frame_purchase', 'frame_purchase', v_row.id::text, 'frame:' || v_row.id);
  insert into public.user_frames (user_id, frame_id, expires_at) values (uid, p_frame_id, v_expires)
    on conflict (user_id, frame_id) do update set expires_at = excluded.expires_at, acquired_at = now();
  insert into public.platform_ledger (bucket, unit, amount, ref_type, ref_id)
    values ('frame_sales', 'coins', v_frame.coin_price, 'frame_purchase', v_row.id::text);
  return v_row;
end $$;
revoke execute on function public.buy_frame(text, text) from public, anon;
grant execute on function public.buy_frame(text, text) to authenticated;
