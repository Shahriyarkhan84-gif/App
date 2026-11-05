-- Bug fixes from the 5 Nov 2026 bug list.
--
-- #4  The hand-given blue tick is gone (the tick comes only from the ID check), but set_profile_verified
--     could still be called directly. Nobody may call it now; existing owner ticks are cleared so the
--     database matches what the app shows.
-- #6  Zyna AI's stake was saved but never used or shown: the column goes.
-- #7  The game's housekeeping ran on every 2-second refresh: unsettled rounds are now found through a
--     small index, and old rounds are cleaned up only when a round was actually settled.

revoke execute on function public.set_profile_verified(text, boolean) from public, anon, authenticated;
update public.profiles set owner_verified_at = null where owner_verified_at is not null;

create or replace function private.xyz_ensure_round(p_no bigint)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_cards smallint[]; s int[]; v_start timestamptz := to_timestamp(p_no * 40);
begin
  if exists (select 1 from public.xyz_rounds where round_no = p_no) then return; end if;
  loop
    select array_agg(v) into v_cards from (select v::smallint from generate_series(0, 51) v order by random() limit 9) d;
    s := array[private.xyz_score(v_cards[1:3]), private.xyz_score(v_cards[4:6]), private.xyz_score(v_cards[7:9])];
    exit when (select count(*) from unnest(s) x where x = (select max(y) from unnest(s) y)) = 1;
  end loop;
  insert into public.xyz_rounds (round_no, starts_at, picks_close_at, ends_at, cards, hands, winner, ai_seat)
    values (p_no, v_start, v_start + interval '30 seconds', v_start + interval '40 seconds', v_cards,
            array[private.xyz_hand_name(s[1]), private.xyz_hand_name(s[2]), private.xyz_hand_name(s[3])],
            case greatest(s[1], s[2], s[3]) when s[1] then 'X' when s[2] then 'Y' else 'Z' end,
            private.xyz_ai_seat(p_no))
    on conflict (round_no) do nothing;
end $$;

alter table public.xyz_rounds drop column if exists ai_bet;

create index if not exists xyz_rounds_unsettled_idx on public.xyz_rounds (round_no) where not settled;

create or replace function private.xyz_settle()
returns void language plpgsql security definer set search_path = ''
as $$
declare v public.xyz_rounds; v_any boolean := false;
begin
  for v in select * from public.xyz_rounds where not settled and picks_close_at <= now() order by round_no limit 5 for update skip locked loop
    update public.xyz_bets set payout = case when seat = v.winner then (amount * 29) / 10 else 0 end where round_no = v.round_no;
    update public.xyz_players p set points = p.points + b.payout, played = p.played + 1,
        won = p.won + (b.payout > 0)::int, updated_at = now()
      from public.xyz_bets b where b.round_no = v.round_no and b.user_id = p.user_id;
    update public.xyz_rounds set settled = true where round_no = v.round_no;
    v_any := true;
  end loop;
  -- Keep a day of rounds (the history needs only the last 10); only after settling, not on every refresh.
  if v_any then delete from public.xyz_rounds where ends_at < now() - interval '1 day'; end if;
end $$;

revoke all on function private.xyz_ensure_round(bigint), private.xyz_settle() from public, anon, authenticated;
