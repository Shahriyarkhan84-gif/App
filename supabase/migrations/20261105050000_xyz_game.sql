-- X · Y · Z mini game (live room, option A "Compact strip", Figma 5 Nov 2026).
-- FREE: no coins, diamonds or money go in or come out. Players earn points, streaks and a rank only;
-- points can't be bought, sent, withdrawn or swapped for anything.
--
-- One shared round every 40 s for everyone: 30 s to pick X, Y or Z, then 10 s for the reveal and
-- result. The server deals 3 cards to each seat when the round is created and decides the winner at
-- that moment. Nobody (not even the app) can read the cards before picks close: the tables have no
-- client grants and xyz_state() only returns the hands once the 30 s are up.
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
  settled boolean not null default false
);

create table public.xyz_picks (
  round_no bigint not null references public.xyz_rounds (round_no) on delete cascade,
  user_id text not null references public.profiles (id) on delete cascade,
  seat text not null check (seat in ('X', 'Y', 'Z')),
  created_at timestamptz not null default now(),
  primary key (round_no, user_id)
);
create index xyz_picks_user_idx on public.xyz_picks (user_id);

create table public.xyz_players (
  user_id text primary key references public.profiles (id) on delete cascade,
  points bigint not null default 0 check (points >= 0),
  streak int not null default 0,
  best_streak int not null default 0,
  played int not null default 0,
  won int not null default 0,
  updated_at timestamptz not null default now()
);
create index xyz_players_points_idx on public.xyz_players (points desc);

-- Everything goes through the security definer functions below; clients read and write nothing directly.
alter table public.xyz_rounds enable row level security;
alter table public.xyz_picks enable row level security;
alter table public.xyz_players enable row level security;
revoke all on public.xyz_rounds, public.xyz_picks, public.xyz_players from anon, authenticated;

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
  insert into public.xyz_rounds (round_no, starts_at, picks_close_at, ends_at, cards, hands, winner)
    values (p_no, v_start, v_start + interval '30 seconds', v_start + interval '40 seconds', v_cards,
            array[private.xyz_hand_name(s[1]), private.xyz_hand_name(s[2]), private.xyz_hand_name(s[3])],
            case greatest(s[1], s[2], s[3]) when s[1] then 'X' when s[2] then 'Y' else 'Z' end)
    on conflict (round_no) do nothing;
end $$;

-- Gives out points for rounds whose picks have closed. Runs once per round (row lock + flag).
-- Right pick: +10 points, +2 more per streak step (max +30 a round). Wrong pick: streak back to 0.
create or replace function private.xyz_settle()
returns void language plpgsql security definer set search_path = ''
as $$
declare v public.xyz_rounds;
begin
  for v in select * from public.xyz_rounds where not settled and picks_close_at <= now() order by round_no limit 5 for update skip locked loop
    insert into public.xyz_players as p (user_id, points, streak, best_streak, played, won)
      select k.user_id, case when k.seat = v.winner then 10 else 0 end, case when k.seat = v.winner then 1 else 0 end,
             case when k.seat = v.winner then 1 else 0 end, 1, case when k.seat = v.winner then 1 else 0 end
      from public.xyz_picks k where k.round_no = v.round_no
    on conflict (user_id) do update set
      points = p.points + case when excluded.won = 1 then least(10 + 2 * p.streak, 30) else 0 end,
      streak = case when excluded.won = 1 then p.streak + 1 else 0 end,
      best_streak = greatest(p.best_streak, case when excluded.won = 1 then p.streak + 1 else 0 end),
      played = p.played + 1,
      won = p.won + excluded.won,
      updated_at = now();
    update public.xyz_rounds set settled = true where round_no = v.round_no;
  end loop;
  -- Keep a day of rounds; the history only needs the last 10.
  delete from public.xyz_rounds where ends_at < now() - interval '1 day';
end $$;

-- Everything the game panel needs, in one call. Polled by the app (about every 2 s while open).
create or replace function public.xyz_state()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_no bigint := floor(extract(epoch from now()) / 40)::bigint;
  v public.xyz_rounds; v_closed boolean; v_counts jsonb; v_me jsonb; v_pick text; v_hist jsonb;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  perform private.xyz_ensure_round(v_no);
  perform private.xyz_settle();
  select * into v from public.xyz_rounds where round_no = v_no;
  v_closed := now() >= v.picks_close_at;
  select jsonb_build_object('X', count(*) filter (where seat = 'X'), 'Y', count(*) filter (where seat = 'Y'), 'Z', count(*) filter (where seat = 'Z'))
    into v_counts from public.xyz_picks where round_no = v_no;
  select seat into v_pick from public.xyz_picks where round_no = v_no and user_id = uid;
  select jsonb_build_object('points', p.points, 'streak', p.streak, 'best_streak', p.best_streak, 'played', p.played, 'won', p.won,
           'rank', (select count(*) + 1 from public.xyz_players o where o.points > p.points))
    into v_me from public.xyz_players p where p.user_id = uid;
  -- Last 10 finished rounds, oldest first (the current one joins once its picks have closed).
  select coalesce(jsonb_agg(jsonb_build_object('round_no', h.round_no, 'winner', h.winner,
           'hand', h.hands[case h.winner when 'X' then 1 when 'Y' then 2 else 3 end]) order by h.round_no), '[]'::jsonb)
    into v_hist from (select * from public.xyz_rounds r where r.picks_close_at <= now() order by r.round_no desc limit 10) h;
  return jsonb_build_object(
    'now', now(), 'round_no', v.round_no, 'starts_at', v.starts_at, 'picks_close_at', v.picks_close_at, 'ends_at', v.ends_at,
    'phase', case when v_closed then 'result' else 'pick' end,
    'counts', v_counts, 'my_pick', v_pick,
    'me', coalesce(v_me, jsonb_build_object('points', 0, 'streak', 0, 'best_streak', 0, 'played', 0, 'won', 0, 'rank', null)),
    'cards', case when v_closed then to_jsonb(v.cards) end,
    'hands', case when v_closed then to_jsonb(v.hands) end,
    'winner', case when v_closed then v.winner end,
    'history', v_hist);
end $$;

-- Pick a seat for the current round (changeable until the 30 s are up).
create or replace function public.xyz_pick(p_seat text)
returns void language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_no bigint := floor(extract(epoch from now()) / 40)::bigint; v public.xyz_rounds;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
  if p_seat not in ('X', 'Y', 'Z') then raise exception 'invalid_seat'; end if;
  perform private.xyz_ensure_round(v_no);
  select * into v from public.xyz_rounds where round_no = v_no;
  if now() >= v.picks_close_at then raise exception 'round_closed'; end if;
  insert into public.xyz_picks (round_no, user_id, seat) values (v_no, uid, p_seat)
    on conflict (round_no, user_id) do update set seat = excluded.seat, created_at = now();
end $$;

-- A deleted account's game stats and picks go with it.
create or replace function private.xyz_forget_deleted()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.xyz_picks where user_id = new.id;
  delete from public.xyz_players where user_id = new.id;
  return new;
end $$;
create trigger xyz_forget_deleted after update of deleted_at on public.profiles
  for each row when (new.deleted_at is not null and old.deleted_at is null) execute function private.xyz_forget_deleted();

revoke all on function private.xyz_score(smallint[]), private.xyz_hand_name(int), private.xyz_ensure_round(bigint),
  private.xyz_settle(), private.xyz_forget_deleted() from public, anon, authenticated;
revoke all on function public.xyz_state(), public.xyz_pick(text) from public, anon;
grant execute on function public.xyz_state(), public.xyz_pick(text) to authenticated;
