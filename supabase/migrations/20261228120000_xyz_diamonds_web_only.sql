-- xyz_bet() currently trusts whatever p_currency the caller sends: the app's own UI never asks
-- for 'diamonds' on iOS/Android (src/lib/xyz.ts picks by Platform.OS), but nothing server-side
-- stopped a direct API call from staking real diamonds anyway. Diamond-staking is meant to be a
-- web-only feature (docs/APPLE_POLICY.md, docs/xyz_points_on_native.sql) -- the website legitimately
-- offers it to the same authenticated users, so this isn't a privilege escalation, but the backend
-- should still enforce the same restriction it claims rather than relying purely on client behaviour.
-- A browser always sends Origin (and/or Referer) on a cross-origin fetch, which a stock app build
-- never does and never needs to -- so requiring a zynalive.com origin for the 'diamonds' branch
-- blocks any request that isn't actually coming from the website, without touching the free 'points'
-- path the native app uses.

create or replace function private.request_origin()
returns text language plpgsql stable set search_path = ''
as $$
declare h json;
begin
  h := nullif(current_setting('request.headers', true), '')::json;
  return coalesce(h->>'origin', h->>'referer');
exception when others then
  return null;
end $$;

create or replace function public.xyz_bet(p_seat text, p_amount bigint, p_currency text default 'diamonds')
returns bigint language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_no bigint := floor(extract(epoch from now()) / 40)::bigint;
  v public.xyz_rounds; v_wallet public.wallets; v_me public.xyz_players; v_bet public.xyz_bets; v_total bigint; v_balance bigint;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
  if (select age_check from public.profiles where id = uid) = 'minor' then raise exception 'under_18'; end if;
  if p_seat not in ('X', 'Y', 'Z') then raise exception 'invalid_seat'; end if;
  if p_amount not in (100, 1000, 10000, 100000) then raise exception 'invalid_amount'; end if;
  if p_currency not in ('points', 'diamonds') then raise exception 'invalid_action'; end if;
  if p_currency = 'diamonds' and coalesce(private.request_origin(), '') !~ '^https://([a-z0-9-]+\.)?zynalive\.com(/|$)'
    then raise exception 'web_only'; end if;
  perform private.xyz_ensure_round(v_no);
  select * into v from public.xyz_rounds where round_no = v_no;
  if now() >= v.picks_close_at then raise exception 'round_closed'; end if;
  select * into v_bet from public.xyz_bets where round_no = v_no and user_id = uid;
  if v_bet.user_id is not null and v_bet.currency <> p_currency then raise exception 'round_closed'; end if;
  if v_bet.user_id is not null and v_bet.seat <> p_seat then raise exception 'one_seat_per_round'; end if;
  v_total := coalesce(v_bet.amount, 0) + p_amount;
  if v_total > 100000 then raise exception 'bet_limit'; end if;

  if p_currency = 'diamonds' then
    v_wallet := private.lock_wallet(uid);       -- serializes this player's spends
    if v_wallet.frozen then raise exception 'wallet_frozen'; end if;
    if v_wallet.coin_balance < p_amount then raise exception 'insufficient_coins'; end if;
    perform private.xyz_player(uid);            -- stats row, no points spent
    insert into public.xyz_bets (round_no, user_id, seat, amount, currency) values (v_no, uid, p_seat, p_amount, 'diamonds')
      on conflict (round_no, user_id) do update set amount = public.xyz_bets.amount + excluded.amount;
    -- The running total makes each debit's key unique (one seat per round, amounts only go up).
    v_balance := private.apply_coin_delta(uid, -p_amount, 'game_bet', 'xyz_round', v_no::text,
      'xyz:bet:' || v_no || ':' || uid || ':' || v_total);
  else
    v_me := private.xyz_player(uid);            -- locks the row, tops up to 50,000 once a day
    if v_me.points < p_amount then raise exception 'insufficient_points'; end if;
    update public.xyz_players set points = points - p_amount, updated_at = now() where user_id = uid returning points into v_balance;
    insert into public.xyz_bets (round_no, user_id, seat, amount, currency) values (v_no, uid, p_seat, p_amount, 'points')
      on conflict (round_no, user_id) do update set amount = public.xyz_bets.amount + excluded.amount;
  end if;

  return v_balance;
end $$;

revoke all on function public.xyz_bet(text, bigint, text) from public, anon;
grant execute on function public.xyz_bet(text, bigint, text) to authenticated;
