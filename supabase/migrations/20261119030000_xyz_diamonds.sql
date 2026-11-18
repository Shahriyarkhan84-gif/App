-- X · Y · Z game with real Zynalive diamonds (owner decision, 19 Nov 2026, after being told that
-- real-money betting breaks Google Play's gambling rules without a licence and Pakistani law).
--   * A bet takes diamonds from the wallet; a win pays 2.9x back in diamonds. Both go in the wallet
--     history (coin_transactions: game_bet / game_win) with a unique key, so nothing is paid twice.
--   * Under-18s, restricted accounts and frozen wallets can't play. Same chips and 100,000 per round.
--   * Bets placed with the old free points (before this change) are never paid in diamonds.
--   * The house result per round goes in platform_ledger (bucket xyz_net).
--   * History: the last 20 rounds, each with your own bet and result.

alter table public.coin_transactions drop constraint if exists coin_transactions_kind_check;
alter table public.coin_transactions add constraint coin_transactions_kind_check
  check (kind in ('purchase', 'gift_sent', 'refund', 'chargeback', 'adjustment', 'frame_purchase', 'promotion', 'reseller', 'agency',
                  'game_bet', 'game_win'));

-- Old bets were free points; new ones are diamonds.
alter table public.xyz_bets add column if not exists currency text not null default 'points' check (currency in ('points', 'diamonds'));
alter table public.xyz_bets alter column currency set default 'diamonds';

create or replace function public.xyz_bet(p_seat text, p_amount bigint)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_no bigint := floor(extract(epoch from now()) / 40)::bigint;
  v public.xyz_rounds; v_wallet public.wallets; v_bet public.xyz_bets; v_total bigint;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
  if (select age_check from public.profiles where id = uid) = 'minor' then raise exception 'under_18'; end if;
  if p_seat not in ('X', 'Y', 'Z') then raise exception 'invalid_seat'; end if;
  if p_amount not in (100, 1000, 10000, 100000) then raise exception 'invalid_amount'; end if;
  perform private.xyz_ensure_round(v_no);
  select * into v from public.xyz_rounds where round_no = v_no;
  if now() >= v.picks_close_at then raise exception 'round_closed'; end if;
  v_wallet := private.lock_wallet(uid);       -- serializes this player's spends
  if v_wallet.frozen then raise exception 'wallet_frozen'; end if;
  perform private.xyz_player(uid);            -- stats row
  select * into v_bet from public.xyz_bets where round_no = v_no and user_id = uid;
  if v_bet.user_id is not null and v_bet.currency <> 'diamonds' then raise exception 'round_closed'; end if;
  if v_bet.user_id is not null and v_bet.seat <> p_seat then raise exception 'one_seat_per_round'; end if;
  v_total := coalesce(v_bet.amount, 0) + p_amount;
  if v_total > 100000 then raise exception 'bet_limit'; end if;
  if v_wallet.coin_balance < p_amount then raise exception 'insufficient_coins'; end if;
  insert into public.xyz_bets (round_no, user_id, seat, amount, currency) values (v_no, uid, p_seat, p_amount, 'diamonds')
    on conflict (round_no, user_id) do update set amount = public.xyz_bets.amount + excluded.amount;
  -- The running total makes each debit's key unique (one seat per round, amounts only go up).
  return private.apply_coin_delta(uid, -p_amount, 'game_bet', 'xyz_round', v_no::text,
    'xyz:bet:' || v_no || ':' || uid || ':' || v_total);
end $$;

-- Pays out rounds whose bets have closed, once per round (row lock + settled flag + unique wallet key).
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
    update public.xyz_players p set played = p.played + 1, won = p.won + (b2.payout > 0)::int, updated_at = now()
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

-- Everything the game panel needs, in one call. `diamonds` (also sent as `points` for older apps) is
-- the wallet balance.
create or replace function public.xyz_state()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_no bigint := floor(extract(epoch from now()) / 40)::bigint;
  v public.xyz_rounds; v_closed boolean; v_totals jsonb; v_bal bigint; v_bet public.xyz_bets; v_hist jsonb; v_last jsonb;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  perform private.xyz_ensure_round(v_no);
  perform private.xyz_settle();
  select coin_balance into v_bal from public.wallets where user_id = uid;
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
    'points', coalesce(v_bal, 0),
    'last', v_last,
    'cards', case when v_closed then to_jsonb(v.cards) end,
    'hands', case when v_closed then to_jsonb(v.hands) end,
    'winner', case when v_closed then v.winner end,
    'history', v_hist);
end $$;
