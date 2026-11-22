-- SVIP levels (owner, 22 Nov 2026): SVIP is earned by the coins a person has sent in gifts, in 10
-- levels. The owner's thresholds live in platform_settings.svip_levels (coins sent, net of gifts
-- clawed back by refunds/chargebacks). Items marked with a minimum SVIP level (frame_catalog.min_svip)
-- stay locked until the buyer reaches it; the lock is checked on the server in buy_frame.
insert into public.platform_settings (key, value)
values ('svip_levels', '[20000, 100000, 500000, 1000000, 5000000, 10000000, 50000000, 100000000, 500000000, 1000000000]')
on conflict (key) do nothing;

-- The SVIP level (0 = none) for a number of coins sent.
create or replace function private.svip_level_for(p_sent bigint)
returns int language sql stable set search_path = ''
as $$
  select count(*)::int from jsonb_array_elements_text(
    coalesce((select value from public.platform_settings where key = 'svip_levels'), '[]'::jsonb)) t
  where t::bigint <= coalesce(p_sent, 0)
$$;

create or replace function private.coins_sent(p_user text)
returns bigint language sql stable set search_path = ''
as $$ select coalesce(sum(coins_total - clawed_coins), 0)::bigint from public.gifts where sender_id = p_user $$;

-- Anyone's SVIP level (for badges); only the level, never the amount.
create or replace function public.svip_level(p_user text)
returns int language sql stable security definer set search_path = ''
as $$ select private.svip_level_for(private.coins_sent(p_user)) $$;
revoke execute on function public.svip_level(text) from public, anon;
grant execute on function public.svip_level(text) to authenticated;

-- Your own SVIP progress: level, coins sent, the next level's threshold (null at the top) and all thresholds.
create or replace function public.my_svip()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_sent bigint;
  v_levels jsonb := coalesce((select value from public.platform_settings where key = 'svip_levels'), '[]'::jsonb);
  v_level int;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  v_sent := private.coins_sent(uid);
  v_level := private.svip_level_for(v_sent);
  return jsonb_build_object('level', v_level, 'sent', v_sent, 'levels', v_levels,
    'next_at', case when v_level < jsonb_array_length(v_levels) then (v_levels ->> v_level)::bigint end);
end $$;
revoke execute on function public.my_svip() from public, anon;
grant execute on function public.my_svip() to authenticated;

-- Frames locked to an SVIP level. The owner's second-sheet frames need SVIP 1.
alter table public.frame_catalog add column if not exists min_svip int not null default 0 check (min_svip between 0 and 10);
update public.frame_catalog set min_svip = 1 where id in
  ('pic_vip_gold_wings', 'pic_vip_violet', 'pic_svip_gold_wings', 'pic_svip_roses', 'pic_vip_fire_wings', 'pic_svip_headphones', 'pic_zynalive_gold');

-- buy_frame: as before, plus the SVIP lock.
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
  if v_frame.min_svip > 0 and private.svip_level_for(private.coins_sent(uid)) < v_frame.min_svip then
    raise exception 'svip_required';
  end if;

  select * into v_owned from public.user_frames where user_id = uid and frame_id = p_frame_id for update;
  if found and v_owned.expires_at is null then raise exception 'already_owned'; end if;

  if v_wallet.coin_balance < v_frame.coin_price then raise exception 'insufficient_coins'; end if;

  v_expires := case when v_frame.duration_days is null then null
                    else greatest(coalesce(v_owned.expires_at, now()), now()) + make_interval(days => v_frame.duration_days) end;

  insert into public.frame_purchases (user_id, frame_id, coins, expires_at, idempotency_key)
    values (uid, p_frame_id, v_frame.coin_price, v_expires, p_idempotency_key)
    returning * into v_row;

  perform private.apply_coin_delta(uid, -v_frame.coin_price::bigint, 'frame_purchase', 'frame_purchase', v_row.id::text, 'frame:' || v_row.id);

  insert into public.user_frames (user_id, frame_id, expires_at) values (uid, p_frame_id, v_expires)
    on conflict (user_id, frame_id) do update set expires_at = excluded.expires_at, acquired_at = now();

  insert into public.platform_ledger (bucket, unit, amount, ref_type, ref_id)
    values ('frame_sales', 'coins', v_frame.coin_price, 'frame_purchase', v_row.id::text);

  return v_row;
end $$;
revoke execute on function public.buy_frame(text, text) from public, anon;
grant execute on function public.buy_frame(text, text) to authenticated;
