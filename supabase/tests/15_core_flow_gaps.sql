-- Stage 4 (Test) of the owner's 5-stage pass, 2027. The five flows the owner asked to cover
-- (sign-in, go live, send gift, buy coins, withdraw) already have extensive success/failure
-- coverage in 10_must_pass.sql, 20_host_verification.sql and 99_payment_recovery.sql (see the
-- Stage 4 report). This file only fills two gaps in go_live() that weren't asserted anywhere:
-- a plain not_a_host failure, and that going live twice is idempotent (no duplicate stream row).
create schema tests;
grant usage on schema tests to authenticated, service_role;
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
grant execute on all functions in schema tests to authenticated, service_role;

insert into public.profiles (id, username, display_name, country, role) values
  ('cf_nonhost', 'cf_nonhost', 'CF Nonhost', 'PK', 'USER'),
  ('cf_host', 'cf_host', 'CF Host', 'PK', 'USER');
insert into public.hosts (user_id, status, grandfathered) values ('cf_host', 'active', true);
insert into public.rooms (host_id, cover_url) values ('cf_host', 'https://cdn.test/covers/cf_host/cover.jpg');

-- A plain (non-host) account cannot go live at all.
select set_config('request.jwt.claims', '{"sub":"cf_nonhost"}', false);
set role authenticated;
select tests.fails($$select public.go_live('x', 'chat')$$, '%not_a_host%', 'non-host cannot go live');
reset role;

-- A host going live, then going live again, is idempotent: same room, no second stream row,
-- and the second call's title/category are ignored (go_live returns early once already live).
select set_config('request.jwt.claims', '{"sub":"cf_host"}', false);
set role authenticated;
select public.go_live('CF first', 'chat');
select tests.ok((select current_stream_id from public.rooms where host_id = 'cf_host') is not null, 'first go_live creates a stream');
select public.go_live('CF second title', 'music');
reset role;
select tests.ok((select count(*) from public.streams where host_id = 'cf_host') = 1, 'calling go_live again does not start a second stream');
select tests.ok((select title from public.rooms where host_id = 'cf_host') = 'CF first', 'calling go_live again keeps the live room as-is');

select set_config('request.jwt.claims', '', false);
drop schema tests cascade;
