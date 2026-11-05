-- X · Y · Z mini game (live room, Figma "R3 · Floating glass", 5 Nov 2026).
--
-- POINTS ONLY. Players stake free game points (xyz_players.points) on X, Y or Z. Points are a separate
-- counter from coins/diamonds/beans: they can't be bought, gifted, transferred, withdrawn or swapped
-- for anything, so no money goes in or comes out. Everyone gets 50,000 to start and is topped back up
-- to 50,000 once a day (Pakistan time) if they're below that.
--
-- One shared round every 40 s: 30 s to bet, then 10 s for the reveal and result. The server deals 3
-- cards to each seat when the round is created and fixes the winner then. Nobody (the app included)
-- can read the cards before bets close: the tables have no client grants and xyz_state() only returns
-- the hands once the 30 s are up. A right pick pays 2.9x the stake (rounded down).
--
-- Zyna AI: one computer player makes its own pick each round, following the owner's fixed pattern
-- (private.xyz_ai_seat). It never sees the cards and never changes them, so it can't know the winner. Its pick shows on the seat with a robot badge and in the
-- rules; its stake is NOT added to the seat totals, so the totals only count real people.
--
-- Hands, best first: Trail (three of a rank) > Sequence (three in a row; A-2-3 is the lowest,
-- A-K-Q the highest) > Pair > High card. Ties are re-dealt, so there's always exactly one winner.

create table public.xyz_rounds (
  round_no bigint primary key,                  -- floor(epoch / 40)
  starts_at timestamptz not null,
  picks_close_at timestamptz not null,
  ends_at timestamptz not null,
  cards smallint[] not null,                    -- 9 cards: X = 1..3, Y = 4..6, Z = 7..9; card = (rank-2)*4 + suit
  hands text[] not null,                        -- hand name per seat, same order
  winner text not null check (winner in ('X', 'Y', 'Z')),
  ai_seat text not null check (ai_seat in ('X', 'Y', 'Z')),
  ai_bet bigint not null check (ai_bet > 0),
  settled boolean not null default false
);

create table public.xyz_bets (
  round_no bigint not null references public.xyz_rounds (round_no) on delete cascade,
  user_id text not null references public.profiles (id) on delete cascade,
  seat text not null check (seat in ('X', 'Y', 'Z')),
  amount bigint not null check (amount > 0 and amount <= 100000),
  payout bigint,                                -- set when settled: floor(2.9 x amount), or 0
  created_at timestamptz not null default now(),
  primary key (round_no, user_id)
);
create index xyz_bets_user_idx on public.xyz_bets (user_id, round_no desc);

create table public.xyz_players (
  user_id text primary key references public.profiles (id) on delete cascade,
  points bigint not null default 50000 check (points >= 0),
  topped_up_on date not null default (now() at time zone 'Asia/Karachi')::date,
  played int not null default 0,
  won int not null default 0,
  updated_at timestamptz not null default now()
);

-- Everything goes through the security definer functions below; clients read and write nothing directly.
alter table public.xyz_rounds enable row level security;
alter table public.xyz_bets enable row level security;
alter table public.xyz_players enable row level security;
revoke all on public.xyz_rounds, public.xyz_bets, public.xyz_players from anon, authenticated;

-- Score of a 3-card hand: category * 10000 + tie-break. Category 4 trail, 3 sequence, 2 pair, 1 high.
create or replace function private.xyz_score(c smallint[])
returns int language plpgsql immutable set search_path = ''
as $$
declare r int[]; a int; b int; d int;
begin
  select array_agg(x order by x desc) into r from (select (v / 4) + 2 as x from unnest(c) v) s;
  a := r[1]; b := r[2]; d := r[3];
  if a = b and b = d then return 40000 + a; end if;
  if a = b + 1 and b = d + 1 then return 30000 + a; end if;
  if a = 14 and b = 3 and d = 2 then return 30000 + 3; end if;           -- A-2-3: lowest sequence
  if a = b then return 20000 + a * 15 + d; end if;
  if b = d then return 20000 + b * 15 + a; end if;
  return 10000 + a * 225 + b * 15 + d;
end $$;

create or replace function private.xyz_hand_name(p_score int)
returns text language sql immutable set search_path = ''
as $$ select case p_score / 10000 when 4 then 'Trail' when 3 then 'Sequence' when 2 then 'Pair' else 'High card' end $$;

-- Zyna AI's pick: a fixed repeating pattern set by the owner (5 Nov 2026), A = X, B = Y, C = Z:
-- A C B B A A B B B B A B A B, then again from the start. It only decides the AI's own pick; the cards
-- (and so the winner) are dealt at random as for everyone.
create or replace function private.xyz_ai_seat(p_no bigint)
returns text language sql immutable set search_path = ''
as $$ select (array['X','Z','Y','Y','X','X','Y','Y','Y','Y','X','Y','X','Y'])[1 + (p_no % 14)::int] $$;

-- Creates the round if it doesn't exist yet (deals once; concurrent callers get the same deal).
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
  insert into public.xyz_rounds (round_no, starts_at, picks_close_at, ends_at, cards, hands, winner, ai_seat, ai_bet)
    values (p_no, v_start, v_start + interval '30 seconds', v_start + interval '40 seconds', v_cards,
            array[private.xyz_hand_name(s[1]), private.xyz_hand_name(s[2]), private.xyz_hand_name(s[3])],
            case greatest(s[1], s[2], s[3]) when s[1] then 'X' when s[2] then 'Y' else 'Z' end,
            private.xyz_ai_seat(p_no),
            (array[100, 1000, 1000, 10000])[1 + floor(random() * 4)::int])
    on conflict (round_no) do nothing;
end $$;

-- Pays out rounds whose bets have closed. Runs once per round (row lock + flag).
create or replace function private.xyz_settle()
returns void language plpgsql security definer set search_path = ''
as $$
declare v public.xyz_rounds;
begin
  for v in select * from public.xyz_rounds where not settled and picks_close_at <= now() order by round_no limit 5 for update skip locked loop
    update public.xyz_bets set payout = case when seat = v.winner then (amount * 29) / 10 else 0 end where round_no = v.round_no;
    update public.xyz_players p set points = p.points + b.payout, played = p.played + 1,
        won = p.won + (b.payout > 0)::int, updated_at = now()
      from public.xyz_bets b where b.round_no = v.round_no and b.user_id = p.user_id;
    update public.xyz_rounds set settled = true where round_no = v.round_no;
  end loop;
  -- Keep a day of rounds; the history only needs the last 10.
  delete from public.xyz_rounds where ends_at < now() - interval '1 day';
end $$;

-- The caller's player row, created with 50,000 points, and topped back up to 50,000 once a day.
create or replace function private.xyz_player(p_user text)
returns public.xyz_players language plpgsql security definer set search_path = ''
as $$
declare v public.xyz_players; v_today date := (now() at time zone 'Asia/Karachi')::date;
begin
  insert into public.xyz_players (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into v from public.xyz_players where user_id = p_user for update;
  if v.topped_up_on < v_today then
    update public.xyz_players set points = greatest(points, 50000), topped_up_on = v_today, updated_at = now()
      where user_id = p_user returning * into v;
  end if;
  return v;
end $$;

-- Everything the game panel needs, in one call. Polled by the app (about every 2 s while open).
create or replace function public.xyz_state()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_no bigint := floor(extract(epoch from now()) / 40)::bigint;
  v public.xyz_rounds; v_closed boolean; v_totals jsonb; v_me public.xyz_players; v_bet public.xyz_bets; v_hist jsonb; v_last jsonb;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  perform private.xyz_ensure_round(v_no);
  perform private.xyz_settle();
  v_me := private.xyz_player(uid);
  select * into v from public.xyz_rounds where round_no = v_no;
  v_closed := now() >= v.picks_close_at;
  select jsonb_build_object('X', coalesce(sum(amount) filter (where seat = 'X'), 0), 'Y', coalesce(sum(amount) filter (where seat = 'Y'), 0),
                            'Z', coalesce(sum(amount) filter (where seat = 'Z'), 0))
    into v_totals from public.xyz_bets where round_no = v_no;
  select * into v_bet from public.xyz_bets where round_no = v_no and user_id = uid;
  -- Your last settled bet (shown as +/- on the result).
  select jsonb_build_object('round_no', b.round_no, 'seat', b.seat, 'amount', b.amount, 'payout', b.payout) into v_last
    from public.xyz_bets b where b.user_id = uid and b.payout is not null order by b.round_no desc limit 1;
  -- Last 10 finished rounds, oldest first (the current one joins once its bets have closed).
  select coalesce(jsonb_agg(jsonb_build_object('round_no', h.round_no, 'winner', h.winner,
           'hand', h.hands[case h.winner when 'X' then 1 when 'Y' then 2 else 3 end]) order by h.round_no), '[]'::jsonb)
    into v_hist from (select * from public.xyz_rounds r where r.picks_close_at <= now() order by r.round_no desc limit 10) h;
  return jsonb_build_object(
    'now', now(), 'round_no', v.round_no, 'starts_at', v.starts_at, 'picks_close_at', v.picks_close_at, 'ends_at', v.ends_at,
    'phase', case when v_closed then 'result' else 'pick' end,
    'totals', v_totals,
    'my_bet', case when v_bet.user_id is null then null else jsonb_build_object('seat', v_bet.seat, 'amount', v_bet.amount) end,
    'ai_seat', v.ai_seat,
    'points', v_me.points,
    'last', v_last,
    'cards', case when v_closed then to_jsonb(v.cards) end,
    'hands', case when v_closed then to_jsonb(v.hands) end,
    'winner', case when v_closed then v.winner end,
    'history', v_hist);
end $$;

-- Put points on a seat for the current round. Tapping again adds more to the same seat; one seat per
-- round; at most 100,000 per round. The stake leaves your points now; a win pays 2.9x.
create or replace function public.xyz_bet(p_seat text, p_amount bigint)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_no bigint := floor(extract(epoch from now()) / 40)::bigint;
  v public.xyz_rounds; v_me public.xyz_players; v_bet public.xyz_bets;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
  if p_seat not in ('X', 'Y', 'Z') then raise exception 'invalid_seat'; end if;
  if p_amount not in (100, 1000, 10000, 100000) then raise exception 'invalid_amount'; end if;
  perform private.xyz_ensure_round(v_no);
  select * into v from public.xyz_rounds where round_no = v_no;
  if now() >= v.picks_close_at then raise exception 'round_closed'; end if;
  v_me := private.xyz_player(uid);           -- locks the player row
  select * into v_bet from public.xyz_bets where round_no = v_no and user_id = uid;
  if v_bet.user_id is not null and v_bet.seat <> p_seat then raise exception 'one_seat_per_round'; end if;
  if coalesce(v_bet.amount, 0) + p_amount > 100000 then raise exception 'bet_limit'; end if;
  if v_me.points < p_amount then raise exception 'insufficient_points'; end if;
  update public.xyz_players set points = points - p_amount, updated_at = now() where user_id = uid;
  insert into public.xyz_bets (round_no, user_id, seat, amount) values (v_no, uid, p_seat, p_amount)
    on conflict (round_no, user_id) do update set amount = public.xyz_bets.amount + excluded.amount;
  return v_me.points - p_amount;
end $$;

-- A deleted account's game points and bets go with it.
create or replace function private.xyz_forget_deleted()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.xyz_bets where user_id = new.id;
  delete from public.xyz_players where user_id = new.id;
  return new;
end $$;
create trigger xyz_forget_deleted after update of deleted_at on public.profiles
  for each row when (new.deleted_at is not null and old.deleted_at is null) execute function private.xyz_forget_deleted();

revoke all on function private.xyz_score(smallint[]), private.xyz_hand_name(int), private.xyz_ensure_round(bigint),
  private.xyz_settle(), private.xyz_player(text), private.xyz_ai_seat(bigint), private.xyz_forget_deleted() from public, anon, authenticated;
revoke all on function public.xyz_state(), public.xyz_bet(text, bigint) from public, anon;
grant execute on function public.xyz_state(), public.xyz_bet(text, bigint) to authenticated;
