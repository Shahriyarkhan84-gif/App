-- Broader IDOR / cross-user access audit (Stage 2 of the owner's 5-stage pass). Two regular
-- accounts (A, B); A must never see or touch B's private rows directly or through an RPC.
-- Complements 13_idor_audit.sql (which covers the agency-poaching fix only).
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
create function tests.count_sql(p_sql text) returns bigint language plpgsql as $$
declare v_n bigint;
begin
  execute p_sql into v_n;
  return v_n;
end $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into public.profiles (id, username, display_name, country, signup_country, role) values
  ('idor2_a', 'idor2_a', 'IDOR2 A', 'PK', 'PK', 'USER'),
  ('idor2_b', 'idor2_b', 'IDOR2 B', 'PK', 'PK', 'HOST');
insert into public.hosts (user_id) values ('idor2_b');

-- B's private rows: wallet balance, a payment, a withdrawal, a DM to a third party, a report, a support ticket.
insert into public.profiles (id, username, display_name, country, role) values ('idor2_c', 'idor2_c', 'IDOR2 C', 'PK', 'USER');
set role service_role;
insert into public.wallets (user_id, coin_balance) values ('idor2_b', 5000);
insert into public.payments (user_id, provider, provider_ref, status, amount_minor, currency, coins)
  values ('idor2_b', 'stripe', 'cs_idor2_b', 'paid', 1000, 'pkr', 100);
insert into public.withdrawals (host_id, coins, amount_minor, currency, payout_method, status)
  values ('idor2_b', 2000, 6000, 'pkr', '{"method":"easypaisa","account":"03001234567"}'::jsonb, 'requested');
insert into public.direct_messages (sender_id, recipient_id, body) values ('idor2_b', 'idor2_c', 'private dm, B to C');
insert into public.reports (reporter_id, target_type, target_id, reason) values ('idor2_b', 'user', 'idor2_c', 'test report');
insert into public.support_tickets (user_id, subject, body) values ('idor2_b', 'B''s ticket', 'private support text');
reset role;

select set_config('request.jwt.claims', '{"sub":"idor2_a"}', false);
set role authenticated;

select tests.ok(tests.count_sql('select count(*) from (select 1 from public.wallets where user_id = ''idor2_b'') t') = 0,
  'A cannot read B''s wallet row directly');
select tests.ok(tests.count_sql('select count(*) from (select 1 from public.payments where user_id = ''idor2_b'') t') = 0,
  'A cannot read B''s payment row directly');
select tests.ok(tests.count_sql('select count(*) from (select 1 from public.withdrawals where host_id = ''idor2_b'') t') = 0,
  'A cannot read B''s withdrawal row directly');
select tests.ok(tests.count_sql('select count(*) from (select 1 from public.direct_messages where sender_id = ''idor2_b'' and recipient_id = ''idor2_c'') t') = 0,
  'A (not a participant) cannot read B''s DM to C directly');
select tests.ok(tests.count_sql('select count(*) from (select 1 from public.reports where reporter_id = ''idor2_b'') t') = 0,
  'A cannot read B''s report directly');
select tests.ok(tests.count_sql('select count(*) from (select 1 from public.support_tickets where user_id = ''idor2_b'') t') = 0,
  'A cannot read B''s support ticket directly');

-- A cannot mark B's DM as read either (UPDATE policy is recipient-only; RLS filters the target
-- set silently rather than raising, so the right check is that the update affects 0 rows).
update public.direct_messages set read_at = now() where sender_id = 'idor2_b' and recipient_id = 'idor2_c';
reset role;

set role service_role;
select tests.ok((select read_at is null from public.direct_messages where sender_id = 'idor2_b' and recipient_id = 'idor2_c'),
  'B''s DM to C was not marked read by A''s attempt');
reset role;

-- Legitimate case: B can still read all of their own rows.
select set_config('request.jwt.claims', '{"sub":"idor2_b"}', false);
set role authenticated;
select tests.ok(tests.count_sql('select count(*) from (select 1 from public.wallets where user_id = ''idor2_b'') t') = 1, 'B can read own wallet');
select tests.ok(tests.count_sql('select count(*) from (select 1 from public.payments where user_id = ''idor2_b'') t') = 1, 'B can read own payment');
select tests.ok(tests.count_sql('select count(*) from (select 1 from public.withdrawals where host_id = ''idor2_b'') t') = 1, 'B can read own withdrawal');
select tests.ok(tests.count_sql('select count(*) from (select 1 from public.direct_messages where sender_id = ''idor2_b'') t') = 1, 'B can read own sent DM');
select tests.ok(tests.count_sql('select count(*) from (select 1 from public.reports where reporter_id = ''idor2_b'') t') = 1, 'B can read own report');
select tests.ok(tests.count_sql('select count(*) from (select 1 from public.support_tickets where user_id = ''idor2_b'') t') = 1, 'B can read own support ticket');
reset role;

-- C (the DM recipient) can read it too, same policy, other side of the OR clause.
select set_config('request.jwt.claims', '{"sub":"idor2_c"}', false);
set role authenticated;
select tests.ok(tests.count_sql('select count(*) from (select 1 from public.direct_messages where sender_id = ''idor2_b'' and recipient_id = ''idor2_c'') t') = 1,
  'C (the recipient) can read the DM B sent them');
reset role;

select set_config('request.jwt.claims', '', false);
drop schema tests cascade;
