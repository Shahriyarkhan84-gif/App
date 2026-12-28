-- X · Y · Z mini game: hand ranking, cards hidden until bets close, no client access to the tables,
-- diamonds staked from the wallet and paid 2.9x exactly once (19 Nov: real diamonds), limits, under-18s
-- refused, old free-point bets never paid in diamonds, AI pick kept out of the totals,
-- and deleted accounts' game data removed.
create schema tests;
grant usage on schema tests to anon, authenticated, service_role;
create function tests.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if p_cond is distinct from true then raise exception 'TEST FAILED: %', p_msg; end if;
end $$;
create function tests.fails(p_sql text, p_like text, p_msg text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'TEST FAILED (no error): %', p_msg;
exception when others then
  if sqlerrm like 'TEST FAILED%' then raise; end if;
  if sqlerrm not like p_like then raise exception 'TEST FAILED (wrong error "%"): %', sqlerrm, p_msg; end if;
end $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
-- card = (rank - 2) * 4 + suit
create function tests.c(r int, s int default 0) returns smallint language sql as $$ select ((r - 2) * 4 + s)::smallint $$;
grant execute on function tests.c(int, int) to anon, authenticated, service_role;
create function tests.cur() returns bigint language sql as $$ select floor(extract(epoch from now()) / 40)::bigint $$;
grant execute on function tests.cur() to anon, authenticated, service_role;

insert into public.profiles (id, username, display_name) values ('xyz_a', 'xyz_a', 'A'), ('xyz_b', 'xyz_b', 'B'), ('xyz_c', 'xyz_c', 'C');
insert into public.wallets (user_id, coin_balance) values ('xyz_a', 50000), ('xyz_b', 0), ('xyz_c', 0);

---------------------------------------------------------------------------------------
-- Hand ranking: Trail > Sequence > Pair > High card; A-2-3 lowest run, A-K-Q highest
---------------------------------------------------------------------------------------
select tests.ok(private.xyz_score(array[tests.c(2), tests.c(2,1), tests.c(2,2)]) > private.xyz_score(array[tests.c(14), tests.c(13,1), tests.c(12)]), 'trail of 2s beats A-K-Q');
select tests.ok(private.xyz_score(array[tests.c(5), tests.c(6,1), tests.c(7)]) > private.xyz_score(array[tests.c(14), tests.c(14,1), tests.c(13)]), 'sequence beats pair of aces');
select tests.ok(private.xyz_score(array[tests.c(2), tests.c(2,1), tests.c(3)]) > private.xyz_score(array[tests.c(14), tests.c(13,1), tests.c(11)]), 'pair beats high card');
select tests.ok(private.xyz_score(array[tests.c(14), tests.c(2,1), tests.c(3)]) < private.xyz_score(array[tests.c(2), tests.c(3,1), tests.c(4)]), 'A-2-3 is the lowest sequence');
select tests.ok(private.xyz_score(array[tests.c(14), tests.c(13,1), tests.c(12)]) > private.xyz_score(array[tests.c(13), tests.c(12,1), tests.c(11)]), 'A-K-Q is the highest sequence');
select tests.ok(private.xyz_score(array[tests.c(9), tests.c(9,1), tests.c(4)]) > private.xyz_score(array[tests.c(8), tests.c(8,1), tests.c(14)]), 'higher pair wins');
select tests.ok(private.xyz_hand_name(private.xyz_score(array[tests.c(7), tests.c(7,1), tests.c(7,2)])) = 'Trail', 'trail named');
select tests.ok(private.xyz_hand_name(private.xyz_score(array[tests.c(4), tests.c(9,1), tests.c(13)])) = 'High card', 'high card named');

---------------------------------------------------------------------------------------
-- Zyna AI follows the owner's pattern A C B B A A B B B B A B A B (A = X, B = Y, C = Z), repeating
---------------------------------------------------------------------------------------
select tests.ok((select string_agg(private.xyz_ai_seat(n), '' order by n) from generate_series(0, 27) n) = 'XZYYXXYYYYXYXY' || 'XZYYXXYYYYXYXY', 'AI pattern repeats every 14 rounds');
select private.xyz_ensure_round(1400);
select tests.ok((select ai_seat from public.xyz_rounds where round_no = 1400) = 'X' and (select ai_seat from public.xyz_rounds where round_no = 1401) is null, 'round uses the pattern');
delete from public.xyz_rounds where round_no = 1400;

---------------------------------------------------------------------------------------
-- No client access to the tables or the private functions
---------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"xyz_a"}', false);
set role authenticated;
select tests.fails($$select * from public.xyz_rounds$$, '%permission denied%', 'clients cannot read the deal');
select tests.fails($$insert into public.xyz_players (user_id, points) values ('xyz_a', 999999)$$, '%permission denied%', 'clients cannot write points');
select tests.fails($$insert into public.xyz_bets (round_no, user_id, seat, amount) values (1, 'xyz_a', 'X', 100)$$, '%permission denied%', 'clients cannot write bets directly');
select tests.fails($$select private.xyz_settle()$$, '%permission denied%', 'clients cannot settle');
select tests.fails($$select public.xyz_bet('W', 100)$$, '%invalid_seat%', 'only X, Y or Z');
select tests.fails($$select public.xyz_bet('X', 500)$$, '%invalid_amount%', 'only 100, 1K, 10K or 100K chips');
reset role;
set role anon;
select tests.fails($$select public.xyz_state()$$, '%permission denied%', 'signed-out callers cannot play');
reset role;

---------------------------------------------------------------------------------------
-- Cards hidden while betting; bets, limits; shown once bets close
---------------------------------------------------------------------------------------
-- This file's diamond bets simulate the website (the only place diamonds may be staked, below);
-- set it once here so every pre-existing diamonds assertion below keeps the origin it needs.
select set_config('request.headers', '{"origin":"https://zynalive.com"}', false);
select private.xyz_ensure_round(tests.cur());
update public.xyz_rounds set picks_close_at = now() + interval '1 hour' where round_no = tests.cur();
select set_config('request.jwt.claims', '{"sub":"xyz_a"}', false);
set role authenticated;
select tests.ok((select public.xyz_state() ->> 'phase') = 'pick', 'pick phase while open');
select tests.ok((select public.xyz_state() -> 'cards') = 'null'::jsonb and (select public.xyz_state() -> 'winner') = 'null'::jsonb, 'cards and winner hidden while betting');
select tests.ok((select (public.xyz_state() ->> 'diamonds')::bigint) = 50000, 'the game shows your wallet diamonds');
select tests.ok(public.xyz_bet('Y', 1000) = 49000, 'stake leaves your wallet');
select tests.ok((select count(*) from public.coin_transactions where user_id = 'xyz_a' and kind = 'game_bet' and delta = -1000) = 1, 'the bet is in the wallet history');
select tests.ok(public.xyz_bet('Y', 10000) = 39000, 'tapping again adds to the same seat');
select tests.fails($$select public.xyz_bet('Z', 100)$$, '%one_seat_per_round%', 'one seat per round');
reset role;
update public.wallets set coin_balance = 500000 where user_id = 'xyz_a';
set role authenticated;
select public.xyz_bet('Y', 10000) from generate_series(1, 8);   -- 91,000
select public.xyz_bet('Y', 1000) from generate_series(1, 9);    -- 100,000
select tests.fails($$select public.xyz_bet('Y', 100)$$, '%bet_limit%', 'at most 100,000 a round');
select tests.ok((public.xyz_state() -> 'my_bet' ->> 'amount')::bigint = 100000 and (public.xyz_state() -> 'my_bet' ->> 'seat') = 'Y', 'my bet returned');
select tests.ok((public.xyz_state() -> 'totals' ->> 'Y')::bigint = 100000 and (public.xyz_state() -> 'totals' ->> 'X')::bigint = 0
  and (public.xyz_state() -> 'totals' ->> 'Z')::bigint = 0, 'totals count people only (the AI pick is not added)');
select tests.ok((public.xyz_state() ->> 'ai_seat') in ('X', 'Y', 'Z'), 'Zyna AI has a pick');
reset role;
select set_config('request.jwt.claims', '{"sub":"xyz_b"}', false);
update public.wallets set coin_balance = 50 where user_id in ('xyz_a', 'xyz_b');
set role authenticated;
select tests.fails($$select public.xyz_bet('X', 100)$$, '%insufficient_coins%', 'cannot stake more diamonds than you have');
reset role;
update public.wallets set coin_balance = 5000, frozen = true where user_id = 'xyz_b';
set role authenticated;
select tests.fails($$select public.xyz_bet('X', 100)$$, '%wallet_frozen%', 'a frozen wallet cannot play');
reset role;
update public.wallets set frozen = false where user_id = 'xyz_b';
update public.profiles set age_check = 'minor' where id = 'xyz_b';
set role authenticated;
select tests.fails($$select public.xyz_bet('X', 100)$$, '%account_restricted%', 'under-18s cannot play (restricted accounts)');
reset role;
update public.profiles set age_check = 'unknown' where id = 'xyz_b';
set role authenticated;
reset role;
update public.xyz_rounds set picks_close_at = now() - interval '1 second' where round_no = tests.cur();
set role authenticated;
select tests.fails($$select public.xyz_bet('Z', 100)$$, '%round_closed%', 'no bets after 30 s');
select tests.ok(jsonb_array_length(public.xyz_state() -> 'cards') = 9 and (public.xyz_state() ->> 'winner') in ('X', 'Y', 'Z'), 'cards and winner shown after close');
reset role;

---------------------------------------------------------------------------------------
-- Payout 2.9x once; losers get nothing; daily top-up only when below 50,000
---------------------------------------------------------------------------------------
delete from public.xyz_players; delete from public.xyz_bets; delete from public.xyz_rounds;
insert into public.xyz_rounds (round_no, starts_at, picks_close_at, ends_at, cards, hands, winner, ai_seat) values
  (1, now() - interval '2 hours', now() - interval '2 hours', now(), '{0,1,2,3,4,5,6,7,8}', '{High card,High card,High card}', 'X', 'Z');
insert into public.xyz_players (user_id, points) values ('xyz_a', 1000), ('xyz_b', 1000), ('xyz_c', 1000);
update public.wallets set coin_balance = 1000 where user_id in ('xyz_a', 'xyz_b', 'xyz_c');
insert into public.xyz_bets (round_no, user_id, seat, amount, currency) values (1, 'xyz_a', 'X', 1000, 'diamonds'), (1, 'xyz_b', 'Y', 1000, 'diamonds'),
  (1, 'xyz_c', 'X', 1000, 'points');
select private.xyz_settle();
select private.xyz_settle();   -- running twice pays nothing extra
select tests.ok((select coin_balance from public.wallets where user_id = 'xyz_a') = 3900, 'winner gets 2.9x the stake in diamonds, once');
select tests.ok((select count(*) from public.coin_transactions where user_id = 'xyz_a' and kind = 'game_win' and delta = 2900) = 1, 'the win is in the wallet history once');
select tests.ok((select coin_balance from public.wallets where user_id = 'xyz_b') = 1000, 'loser gets nothing back');
select tests.ok((select coin_balance from public.wallets where user_id = 'xyz_c') = 1000, 'an old free-points bet is never paid in diamonds');
select tests.ok((select amount from public.platform_ledger where bucket = 'xyz_net' and ref_id = '1') = 2000 - 2900, 'house result recorded per round');
select tests.ok((select payout from public.xyz_bets where user_id = 'xyz_a') = 2900 and (select payout from public.xyz_bets where user_id = 'xyz_b') = 0, 'payouts recorded');
select tests.ok((select won from public.xyz_players where user_id = 'xyz_a') = 1 and (select played from public.xyz_players where user_id = 'xyz_b') = 1, 'stats counted');
update public.xyz_players set topped_up_on = current_date - 2, points = 1000 where user_id = 'xyz_b';
update public.xyz_players set topped_up_on = current_date - 2, points = 70000 where user_id = 'xyz_a';
select tests.ok((private.xyz_player('xyz_b')).points = 50000, 'daily top-up back to 50,000');
select tests.ok((private.xyz_player('xyz_a')).points = 70000, 'no top-up above 50,000');
select tests.ok((private.xyz_player('xyz_b')).points = 50000, 'top-up once a day');

---------------------------------------------------------------------------------------
-- Diamond stakes (real, purchasable money) are a web-only feature (App Store 5.3.3) -- the server
-- enforces that itself via the request's Origin/Referer, not just by trusting the app's own UI to
-- never ask for it. Free points are unaffected by origin.
---------------------------------------------------------------------------------------
select private.xyz_ensure_round(tests.cur());
update public.xyz_rounds set picks_close_at = now() + interval '1 hour' where round_no = tests.cur();
select set_config('request.jwt.claims', '{"sub":"xyz_a"}', false);
set role authenticated;
select set_config('request.headers', '', false);
select tests.fails($$select public.xyz_bet('X', 100, 'diamonds')$$, '%web_only%', 'xyz: no origin header means no diamond bets');
select set_config('request.headers', '{"origin":"https://evil.example.com"}', false);
select tests.fails($$select public.xyz_bet('X', 100, 'diamonds')$$, '%web_only%', 'xyz: a non-zynalive origin cannot stake diamonds');
select set_config('request.headers', '{"origin":"https://zynalive.com"}', false);
select tests.ok(public.xyz_bet('X', 100, 'diamonds') is not null, 'xyz: the website origin can stake diamonds');
reset role;
-- A different user/seat: one bet per user per round, so this needs its own user to avoid colliding
-- with xyz_a's diamond bet above.
select set_config('request.jwt.claims', '{"sub":"xyz_c"}', false);
set role authenticated;
select set_config('request.headers', '', false);
select tests.ok(public.xyz_bet('Y', 100, 'points') is not null, 'xyz: points still work with no origin at all');
reset role;
delete from public.xyz_players; delete from public.xyz_bets; delete from public.xyz_rounds;

---------------------------------------------------------------------------------------
-- Deleting an account removes its game points and bets
---------------------------------------------------------------------------------------
update public.profiles set deleted_at = now() where id = 'xyz_b';
select tests.ok(not exists (select 1 from public.xyz_players where user_id = 'xyz_b') and not exists (select 1 from public.xyz_bets where user_id = 'xyz_b'), 'deleted user forgotten');

delete from public.xyz_players; delete from public.xyz_bets; delete from public.xyz_rounds;
drop schema tests cascade;
