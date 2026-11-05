-- X · Y · Z mini game: hand ranking, cards hidden until picks close, no client access to the
-- tables, points given once per round, streak bonus, and deleted accounts' stats removed.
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

insert into public.profiles (id, username, display_name) values ('xyz_a', 'xyz_a', 'A'), ('xyz_b', 'xyz_b', 'B'), ('xyz_c', 'xyz_c', 'C');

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
-- No client access to the tables or the private functions
---------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"xyz_a"}', false);
set role authenticated;
select tests.fails($$select * from public.xyz_rounds$$, '%permission denied%', 'clients cannot read the deal');
select tests.fails($$insert into public.xyz_players (user_id, points) values ('xyz_a', 999999)$$, '%permission denied%', 'clients cannot write points');
select tests.fails($$insert into public.xyz_picks (round_no, user_id, seat) values (1, 'xyz_a', 'X')$$, '%permission denied%', 'clients cannot write picks directly');
select tests.fails($$select private.xyz_settle()$$, '%permission denied%', 'clients cannot settle');
select tests.fails($$select public.xyz_pick('W')$$, '%invalid_seat%', 'only X, Y or Z');
reset role;
set role anon;
select tests.fails($$select public.xyz_state()$$, '%permission denied%', 'signed-out callers cannot play');
reset role;

---------------------------------------------------------------------------------------
-- Cards stay hidden while picking; shown (with the winner) once picks close
---------------------------------------------------------------------------------------
select private.xyz_ensure_round(floor(extract(epoch from now()) / 40)::bigint);
update public.xyz_rounds set picks_close_at = now() + interval '1 hour' where round_no = floor(extract(epoch from now()) / 40)::bigint;
select set_config('request.jwt.claims', '{"sub":"xyz_a"}', false);
set role authenticated;
select tests.ok((select public.xyz_state() ->> 'phase') = 'pick', 'pick phase while open');
select tests.ok((select public.xyz_state() -> 'cards') = 'null'::jsonb and (select public.xyz_state() -> 'winner') = 'null'::jsonb, 'cards and winner hidden while picking');
select public.xyz_pick('X');
select public.xyz_pick('Y');   -- changing your mind is allowed
select tests.ok((select public.xyz_state() ->> 'my_pick') = 'Y', 'my pick returned');
select tests.ok((select (public.xyz_state() -> 'counts' ->> 'Y')::int) = 1 and (select (public.xyz_state() -> 'counts' ->> 'X')::int) = 0, 'one pick per person');
reset role;
update public.xyz_rounds set picks_close_at = now() - interval '1 second' where round_no = floor(extract(epoch from now()) / 40)::bigint;
set role authenticated;
select tests.fails($$select public.xyz_pick('Z')$$, '%round_closed%', 'no picks after 30 s');
select tests.ok(jsonb_array_length(public.xyz_state() -> 'cards') = 9 and (public.xyz_state() ->> 'winner') in ('X', 'Y', 'Z'), 'cards and winner shown after close');
reset role;

---------------------------------------------------------------------------------------
-- Points once per round; streak bonus; wrong pick resets the streak
---------------------------------------------------------------------------------------
delete from public.xyz_players; delete from public.xyz_picks; delete from public.xyz_rounds;
insert into public.xyz_rounds (round_no, starts_at, picks_close_at, ends_at, cards, hands, winner) values
  (1, now() - interval '3 hours', now() - interval '3 hours', now(), '{0,1,2,3,4,5,6,7,8}', '{High card,High card,High card}', 'X'),
  (2, now() - interval '2 hours', now() - interval '2 hours', now(), '{0,1,2,3,4,5,6,7,8}', '{High card,High card,High card}', 'X'),
  (3, now() - interval '1 hours', now() - interval '1 hours', now(), '{0,1,2,3,4,5,6,7,8}', '{High card,High card,High card}', 'Z');
insert into public.xyz_picks (round_no, user_id, seat) values (1, 'xyz_a', 'X'), (1, 'xyz_b', 'Y'), (2, 'xyz_a', 'X'), (3, 'xyz_a', 'X'), (3, 'xyz_b', 'Z');
select private.xyz_settle();
select private.xyz_settle();   -- running twice gives nothing extra
select tests.ok((select points from public.xyz_players where user_id = 'xyz_a') = 22, 'A: 10 then 12 (streak bonus), then 0');
select tests.ok((select streak from public.xyz_players where user_id = 'xyz_a') = 0 and (select best_streak from public.xyz_players where user_id = 'xyz_a') = 2, 'wrong pick resets the streak, best kept');
select tests.ok((select points from public.xyz_players where user_id = 'xyz_b') = 10 and (select played from public.xyz_players where user_id = 'xyz_b') = 2, 'B: one win out of two');
select tests.ok(not exists (select 1 from public.xyz_players where user_id = 'xyz_c'), 'no row for people who never played');
select tests.ok((select bool_and(settled) from public.xyz_rounds), 'rounds marked settled');

---------------------------------------------------------------------------------------
-- Deleting an account removes its game stats and picks
---------------------------------------------------------------------------------------
update public.profiles set deleted_at = now() where id = 'xyz_b';
select tests.ok(not exists (select 1 from public.xyz_players where user_id = 'xyz_b') and not exists (select 1 from public.xyz_picks where user_id = 'xyz_b'), 'deleted user forgotten');

delete from public.xyz_players; delete from public.xyz_picks; delete from public.xyz_rounds;
drop schema tests cascade;
