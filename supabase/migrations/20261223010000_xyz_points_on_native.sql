-- X · Y · Z: play with free game points on the native (iOS/Android) app, real diamonds only on the
-- web (zynalive.com). Owner decision, 23 Dec 2026, after docs/APPLE_POLICY.md and docs/GOOGLE_POLICY.md
-- flagged that staking real, purchasable diamonds on a 2.9x chance game with a documented cash-out
-- route (win diamonds -> gift a host -> host withdraws cash) breaks App Store 5.3.3/5.3.4 and Google
-- Play's real-money gaming policy with no licence or geo-block in place. The native app binaries
-- submitted to Apple/Google must never stake real money; the web build isn't reviewed by either
-- store, so it keeps the 19 Nov 2026 real-diamonds behaviour unchanged.
--
-- xyz_bet() takes back the currency choice it had before 19 Nov (private.xyz_player().points is the
-- free, non-withdrawable counter: can't be bought, gifted, transferred or swapped for anything). The
-- caller (src/lib/xyz.ts XYZ_CURRENCY) decides by Platform.OS, not by anything the server trusts the
-- client to self-report for money purposes -- there's no money at stake in the 'points' branch, so
-- there's nothing to spoof into getting paid out for real.

drop function if exists public.xyz_bet(text, bigint);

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

-- Pays out rounds whose bets have closed: diamonds bets go back to the wallet (ledgered, as before);
-- points bets go back to the free balance (as before 19 Nov). A round can now have both at once.
create or replace function private.xyz_settle()
returns void language plpgsql security definer set search_path = ''
as $$
declare v public.xyz_rounds; b public.xyz_bets; v_in bigint; v_out bigint;
begin
  for v in select * from public.xyz_rounds where not settled and picks_close_at <= now() order by round_no limit 5 for update skip locked loop
    update public.xyz_bets set payout = case when seat = v.winner then (amount * 29) / 10 else 0 end where round_no = v.round_no;

    for b in select * from public.xyz_bets where round_no = v.round_no and currency = 'diamonds' and payout > 0 loop
      perform private.lock_wallet(b.user_id);
      perform private.apply_coin_delta(b.user_id, b.payout, 'game_win', 'xyz_round', v.round_no::text,
        'xyz:win:' || v.round_no || ':' || b.user_id);
    end loop;

    -- One row per user per round either way, so this also carries played/won for diamonds bettors.
    update public.xyz_players p set points = p.points + (case when b2.currency = 'points' then b2.payout else 0 end),
        played = p.played + 1, won = p.won + (b2.payout > 0)::int, updated_at = now()
      from public.xyz_bets b2 where b2.round_no = v.round_no and b2.user_id = p.user_id;

    select coalesce(sum(amount), 0), coalesce(sum(payout), 0) into v_in, v_out
      from public.xyz_bets where round_no = v.round_no and currency = 'diamonds';
    if v_in > 0 then
      insert into public.platform_ledger (bucket, unit, amount, ref_type, ref_id) values ('xyz_net', 'coins', v_in - v_out, 'xyz_round', v.round_no::text);
    end if;
    update public.xyz_rounds set settled = true where round_no = v.round_no;
  end loop;
  -- Keep a day of rounds; the history needs the last 20.
  delete from public.xyz_rounds where ends_at < now() - interval '1 day';
end $$;

-- xyz_state() now reports the two balances for what they really are: the wallet (diamonds) and the
-- free points balance (points), instead of mirroring the wallet balance under both names.
create or replace function public.xyz_state()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_no bigint := floor(extract(epoch from now()) / 40)::bigint;
  v public.xyz_rounds; v_closed boolean; v_totals jsonb; v_bal bigint; v_points bigint; v_bet public.xyz_bets; v_hist jsonb; v_last jsonb;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  perform private.xyz_ensure_round(v_no);
  perform private.xyz_settle();
  select coin_balance into v_bal from public.wallets where user_id = uid;
  select points into v_points from public.xyz_players where user_id = uid;
  select * into v from public.xyz_rounds where round_no = v_no;
  v_closed := now() >= v.picks_close_at;
  select jsonb_build_object('X', coalesce(sum(amount) filter (where seat = 'X'), 0), 'Y', coalesce(sum(amount) filter (where seat = 'Y'), 0),
                            'Z', coalesce(sum(amount) filter (where seat = 'Z'), 0))
    into v_totals from public.xyz_bets where round_no = v_no;
  select * into v_bet from public.xyz_bets where round_no = v_no and user_id = uid;
  select jsonb_build_object('round_no', b.round_no, 'seat', b.seat, 'amount', b.amount, 'payout', b.payout) into v_last
    from public.xyz_bets b where b.user_id = uid and b.payout is not null order by b.round_no desc limit 1;
  -- Last 20 finished rounds, oldest first, each with your own bet (if any).
  select coalesce(jsonb_agg(jsonb_build_object('round_no', h.round_no, 'winner', h.winner, 'ends_at', h.ends_at,
           'hand', h.hands[case h.winner when 'X' then 1 when 'Y' then 2 else 3 end],
           'my_seat', mb.seat, 'my_amount', mb.amount, 'my_payout', mb.payout) order by h.round_no), '[]'::jsonb)
    into v_hist
    from (select * from public.xyz_rounds r where r.picks_close_at <= now() order by r.round_no desc limit 20) h
    left join public.xyz_bets mb on mb.round_no = h.round_no and mb.user_id = uid;
  return jsonb_build_object(
    'now', now(), 'round_no', v.round_no, 'starts_at', v.starts_at, 'picks_close_at', v.picks_close_at, 'ends_at', v.ends_at,
    'phase', case when v_closed then 'result' else 'pick' end,
    'totals', v_totals,
    'my_bet', case when v_bet.user_id is null then null else jsonb_build_object('seat', v_bet.seat, 'amount', v_bet.amount) end,
    'ai_seat', v.ai_seat,
    'diamonds', coalesce(v_bal, 0),
    'points', coalesce(v_points, 50000),
    'last', v_last,
    'cards', case when v_closed then to_jsonb(v.cards) end,
    'hands', case when v_closed then to_jsonb(v.hands) end,
    'winner', case when v_closed then v.winner end,
    'history', v_hist);
end $$;

revoke all on function public.xyz_bet(text, bigint, text) from public, anon;
grant execute on function public.xyz_bet(text, bigint, text) to authenticated;
