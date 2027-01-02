-- Must-pass security & financial tests (architecture §06) plus economy,
-- moderation and AI trust-boundary coverage. Any failure aborts the run.

-- Test helpers ------------------------------------------------------------------
create schema tests;
grant usage on schema tests to authenticated, service_role;

create function tests.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if p_cond is distinct from true then raise exception 'TEST FAILED: %', p_msg; end if;
end $$;

-- Runs SQL as the current role and requires it to fail with a matching message.
create function tests.fails(p_sql text, p_like text, p_msg text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'TEST FAILED (no error): %', p_msg;
exception when others then
  if sqlerrm like 'TEST FAILED%' then raise; end if;
  if sqlerrm not like p_like then
    raise exception 'TEST FAILED (wrong error "%"): %', sqlerrm, p_msg;
  end if;
end $$;
grant execute on all functions in schema tests to authenticated, service_role;

-- Looks up ids bypassing RLS, so tests can target rows the caller can't see.
create function tests.agency(p_name text) returns uuid language sql security definer
as $$ select id from public.agencies where name = p_name $$;
grant execute on function tests.agency(text) to authenticated, service_role;

create function tests.balance(p_user text) returns bigint language sql security definer
as $$ select coin_balance from public.wallets where user_id = p_user $$;
grant execute on function tests.balance(text) to authenticated, service_role;

-- Fixture-only bypass of become_host()'s own verification gate (covered on its own in
-- 20_host_verification.sql) — this file's fixtures just need a hosts row to exist.
create function tests.ensure_host(p_user text) returns void language sql security definer
as $$ select private.ensure_host(p_user) $$;
grant execute on function tests.ensure_host(text) to authenticated, service_role;

-- Fixtures (as postgres) -----------------------------------------------------------
insert into public.profiles (id, username, display_name, country) values
  ('alice', 'alice', 'Alice', 'PK'), ('bob', 'bob', 'Bob', 'PK'), ('carol', 'carol', 'Carol', 'IN'),
  ('dave', 'dave', 'Dave', 'PK'), ('erin', 'erin', 'Erin', 'IN'), ('agent_a', 'agent_a', 'Agent A', 'PK'),
  ('frank', 'frank', 'Frank', 'BD'), ('owner', 'owner', 'Owner', 'PK'), ('root', 'root', 'Root', 'PK'),
  ('m1', 'mod_one', 'M1', 'PK'), ('m2', 'mod_two', 'M2', 'PK'), ('m3', 'mod_three', 'M3', 'PK'),
  ('m4', 'mod_four', 'M4', 'PK'), ('m5', 'mod_five', 'M5', 'PK');
-- Sign-up country is recorded server-side at sign-up (see 60_signup_country.sql); it decides the region.
update public.profiles set signup_country = country;
update public.profiles set role = 'OWNER_ADMIN' where id = 'owner';
update public.profiles set role = 'SUPER_ADMIN' where id = 'root';

-- Hosts become hosts directly (become_host()'s own new verification gate — 17 Dec 2026 — is
-- covered on its own in 20_host_verification.sql; these fixtures just need the rows).
select tests.ensure_host('bob');
select tests.ensure_host('carol');

-- Identity verification is covered in 20_host_verification.sql; approve these hosts.
update public.hosts set verification_status = 'approved', verified_at = now() where user_id in ('bob', 'carol');

-- Owner creates two agencies; dave runs A (with an agent), erin runs B.
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.create_agency('Agency A', 'dave');
select public.create_agency('Agency B', 'erin');
select public.add_agency_member((select id from public.agencies where name = 'Agency A'), 'agent_a', 'agent');
select public.assign_host_to_agency('bob', (select id from public.agencies where name = 'Agency A'));
select public.assign_host_to_agency('carol', (select id from public.agencies where name = 'Agency B'));
reset role;
update public.creator_earnings set balance = 5000, lifetime = 5000 where host_id in ('bob', 'carol');

-- These checks were written against the original Pakistan packs (ids 1–5); prices moved to new packs on
-- 14 Nov (20261114020000_pk_prices_2_5.sql) and the old ones were switched off, so switch them back on here.
update public.coin_packages set active = true where region = 'PK' and name like '% (retired)';

---------------------------------------------------------------------------------------
-- 1. A user cannot self-promote to admin
---------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$update public.profiles set role = 'SUPER_ADMIN' where id = 'alice'$$, '%permission denied%', 'direct role update');
select tests.fails($$update public.profiles set status = 'active', status_until = null where id = 'alice'$$, '%permission denied%', 'direct status update');
select tests.fails($$select public.set_user_role('alice', 'SUPER_ADMIN')$$, '%forbidden%', 'set_user_role as USER');
select tests.fails($$insert into public.agency_members values ((select id from public.agencies limit 1), 'alice', 'admin')$$, '%permission denied%', 'self-join agency');
select tests.fails($$select public.create_agency('Mine', 'alice')$$, '%forbidden%', 'create agency as USER');
select tests.fails($$select public.set_platform_setting('gift_split', '{"host_pct":100,"stream_pct":0,"owner_pct":0}')$$, '%forbidden%', 'change settings');
-- Allowed: editing own public fields.
update public.profiles set display_name = 'Alice K' where id = 'alice';
update public.profiles set display_name = 'hacked' where id = 'bob'; -- RLS: silently affects 0 rows
reset role;
select tests.ok((select role from public.profiles where id = 'alice') = 'USER', 'alice still USER');
select tests.ok((select display_name from public.profiles where id = 'bob') = 'Bob', 'cannot edit other profile');

-- 1b. Every profile gets a unique, permanent 8-digit user ID.
select tests.ok((select bool_and(user_number between 10000000 and 99999999) from public.profiles), 'user IDs are 8 digits');
select tests.ok((select count(distinct user_number) = count(*) from public.profiles), 'user IDs are unique');
create temp table alice_number as select user_number from public.profiles where id = 'alice';
grant select on alice_number to authenticated;
set role authenticated;
select tests.fails($$update public.profiles set user_number = 12345678 where id = 'alice'$$, '%permission denied%', 'client cannot change own user ID');
select tests.ok((select user_number from public.profiles where id = 'bob') is not null, 'user ID is readable');
reset role;
-- Even privileged writers (webhooks, admins) cannot choose or change it.
insert into public.profiles (id, user_number) values ('newbie', 12345678);
select tests.ok((select user_number from public.profiles where id = 'newbie') <> 12345678, 'insert ignores supplied user ID');
update public.profiles set user_number = 12345678 where id = 'alice';
select tests.ok((select user_number from public.profiles where id = 'alice') = (select user_number from alice_number), 'user ID never changes');
delete from public.profiles where id = 'newbie';
-- Host ID is the same number as the user ID, and can't be changed.
select tests.ok((select bool_and(h.host_code = p.user_number::text) from public.hosts h join public.profiles p on p.id = h.user_id), 'host ID equals user ID');
update public.hosts set host_code = '12345678' where user_id = 'bob';
select tests.ok((select host_code = (select user_number::text from public.profiles where id = 'bob') from public.hosts where user_id = 'bob'), 'host ID never changes');
-- Every user has their own ID: no duplicates, no taking someone else's.
select tests.ok((select count(*) = count(distinct user_number) from public.profiles), 'user IDs unique');
select tests.ok((select count(*) = count(distinct host_code) from public.hosts), 'host IDs unique');
-- Someone else's ID can't be copied onto an account, even by a direct write.
update public.profiles set user_number = (select user_number from public.profiles where id = 'bob') where id = 'alice';
select tests.ok((select a.user_number <> b.user_number from public.profiles a, public.profiles b where a.id = 'alice' and b.id = 'bob'), 'cannot take another user ID');
-- A new account asking for an existing ID gets its own fresh one.
insert into public.profiles (id, username, user_number) values ('dup_user', 'dup_user', (select user_number from public.profiles where id = 'bob'));
select tests.ok((select a.user_number <> b.user_number from public.profiles a, public.profiles b where a.id = 'dup_user' and b.id = 'bob'), 'new account gets its own ID');
-- Even with triggers bypassed, the database refuses a duplicate ID.
set session_replication_role = replica;
select tests.fails($$insert into public.profiles (id, username, user_number) values ('dup_user2', 'dup_user2', (select user_number from public.profiles where id = 'bob'))$$, '%profiles_user_number_key%', 'duplicate user ID rejected');
select tests.fails($$insert into public.hosts (user_id, host_code) values ('dup_user', (select host_code from public.hosts where user_id = 'bob'))$$, '%duplicate key%', 'duplicate host ID rejected');
set session_replication_role = origin;
delete from public.profiles where id = 'dup_user';


-- Only the owner (OWNER_ADMIN) can change roles (17 Dec 2026, owner console): SUPER_ADMIN cannot,
-- the owner can't grant OWNER_ADMIN or change an OWNER_ADMIN's role (even their own), and never self.
select set_config('request.jwt.claims', '{"sub":"root"}', false);
set role authenticated;
select tests.fails($$select public.set_user_role('alice', 'AGENCY_ADMIN')$$, '%forbidden%', 'super admin cannot set roles');
reset role;
insert into public.profiles (id, username, role) values ('owner2', 'owner2', 'OWNER_ADMIN');
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.fails($$select public.set_user_role('owner', 'USER')$$, '%cannot_change_own_role%', 'owner cannot change own role');
select tests.fails($$select public.set_user_role('alice', 'OWNER_ADMIN')$$, '%forbidden%', 'owner cannot grant OWNER_ADMIN');
select tests.fails($$select public.set_user_role('owner2', 'USER')$$, '%forbidden%', 'owner cannot change another OWNER_ADMIN''s role');
select public.set_user_role('root', 'AGENCY_ADMIN');
select tests.ok((select role from public.profiles where id = 'root') = 'AGENCY_ADMIN', 'owner can change a super admin''s role');
reset role;
update public.profiles set role = 'SUPER_ADMIN' where id = 'root'; -- restore for later tests (direct write, bypassing client grants)
delete from public.profiles where id = 'owner2';

---------------------------------------------------------------------------------------
-- 2. An agency cannot reach another agency's data
---------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"dave"}', false);
set role authenticated;
select tests.ok((select count(*) from public.creator_earnings where host_id = 'bob') = 1, 'agency A admin sees own host earnings');
select tests.ok((select count(*) from public.creator_earnings where host_id = 'carol') = 0, 'agency A admin cannot see agency B earnings');
select tests.ok((select count(*) from public.agencies) = 1, 'agency A admin sees only own agency');
select tests.ok((select count(*) from public.agency_members where agency_id = tests.agency('Agency B')) = 0, 'no B members visible');
select tests.fails($$select public.assign_host_to_agency('carol', tests.agency('Agency A'))$$, '%forbidden%', 'agency staff cannot assign hosts (poach from B)');
select tests.fails($$select public.add_agency_member(tests.agency('Agency B'), 'alice', 'agent')$$, '%forbidden%', 'add member to other agency');
select tests.fails($$select public.add_agency_member(null, 'alice', 'agent')$$, '%forbidden%', 'null agency');
select tests.fails($$select public.assign_host_to_agency('alice', tests.agency('Agency B'))$$, '%forbidden%', 'recruit into other agency');
select tests.fails($$update public.creator_earnings set balance = 0 where host_id = 'carol'$$, '%permission denied%', 'write other agency earnings');
reset role;
select tests.ok((select balance from public.creator_earnings where host_id = 'carol') = 5000, 'B earnings untouched');

-- Agents (not admins) cannot see financials, even for their own agency.
select set_config('request.jwt.claims', '{"sub":"agent_a"}', false);
set role authenticated;
select tests.ok((select count(*) from public.creator_earnings) = 0, 'agent sees no earnings');
select tests.ok((select count(*) from public.agencies) = 1, 'agent sees own agency record');
reset role;

---------------------------------------------------------------------------------------
-- 3. A client cannot fabricate a successful payment
---------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select public.ensure_profile();
select tests.fails($$insert into public.payments (user_id, coins, amount_minor, currency, status) values ('alice', 999999, 1, 'pkr', 'paid')$$, '%permission denied%', 'insert paid payment');
select tests.fails($$update public.wallets set coin_balance = 999999 where user_id = 'alice'$$, '%permission denied%', 'edit wallet');
select tests.fails($$insert into public.coin_transactions (user_id, delta, balance_after, kind, idempotency_key) values ('alice', 999999, 999999, 'purchase', 'x')$$, '%permission denied%', 'insert ledger row');
select tests.fails($$select public.internal_create_payment('alice', 1)$$, '%permission denied%', 'create payment rpc');
select tests.fails($$select public.internal_credit_payment('cs_fake', 'pi_fake', 10000, 'pkr')$$, '%permission denied%', 'credit rpc');
select tests.fails($$select public.internal_fail_payment('cs_fake')$$, '%permission denied%', 'fail payment rpc');
select tests.fails($$select public.internal_expire_unstarted_payments('alice')$$, '%permission denied%', 'expire unstarted payments rpc');
select tests.ok(tests.balance('alice') = 0, 'alice balance still 0');
reset role;

---------------------------------------------------------------------------------------
-- 4. A duplicated webhook cannot duplicate coins
---------------------------------------------------------------------------------------
set role service_role;
select public.internal_attach_payment_ref((public.internal_create_payment('alice', 2)).id, 'cs_test_1');
select tests.ok((public.internal_credit_payment('cs_test_1', 'pi_1', 50000, 'pkr') ->> 'credited')::boolean, 'first webhook credits');
select tests.ok(not (public.internal_credit_payment('cs_test_1', 'pi_1', 50000, 'pkr') ->> 'credited')::boolean, 'replayed webhook ignored');
select tests.ok(tests.balance('alice') = 350, 'credited exactly once');
-- An expired / failed checkout closes only a pending payment; a credited one stays paid with its coins.
select tests.ok(not (public.internal_fail_payment('cs_test_1') ->> 'changed')::boolean, 'expired event ignores paid payment');
select tests.ok((select status from public.payments where provider_ref = 'cs_test_1') = 'paid' and tests.balance('alice') = 350, 'paid payment and coins untouched');
select public.internal_attach_payment_ref((public.internal_create_payment('alice', 1)).id, 'cs_test_expired');
select tests.ok((public.internal_fail_payment('cs_test_expired') ->> 'changed')::boolean, 'expired checkout closes pending payment');
select tests.ok((select status from public.payments where provider_ref = 'cs_test_expired') = 'failed', 'pending payment marked failed');
-- A closed payment is credited later only with Stripe's own matching amount (99_payment_recovery.sql); a wrong one never.
select tests.ok(not (public.internal_credit_payment('cs_test_expired', 'pi_x', 1, 'pkr') ->> 'credited')::boolean, 'failed payment never credits with a wrong amount');
-- A retry (dropped connection, double tap) reuses the open checkout instead of starting a second one.
create temp table retry_ids as select (public.internal_create_payment('alice', 3)).id as first_id, (public.internal_create_payment('alice', 3)).id as second_id;
select tests.ok((select first_id = second_id from retry_ids), 'retry returns the same pending payment');
select tests.ok((select count(*) from public.payments where user_id = 'alice' and package_id = 3 and status = 'pending') = 1, 'only one pending payment per package');
select tests.ok((public.internal_create_payment('alice', 4)).id <> (select first_id from retry_ids), 'another package gets its own payment');
-- A paid package is never reused: buying it again is a new purchase.
select tests.ok((public.internal_create_payment('alice', 2)).id <> (select id from public.payments where provider_ref = 'cs_test_1'), 'paid payment not reused');
-- An old pending one (session expired) is not reused either.
update public.payments set created_at = now() - interval '31 minutes' where id = (select first_id from retry_ids);
select tests.ok((public.internal_create_payment('alice', 3)).id <> (select first_id from retry_ids), 'stale pending payment not reused');
-- Reconciliation: a payment whose checkout page was never created is closed after 2 hours;
-- one with a Stripe session, or a recent one, is left for Stripe to decide.
update public.payments set status = 'failed' where user_id = 'alice' and status = 'pending';
create temp table unstarted as select (public.internal_create_payment('alice', 3)).id as old_id;
update public.payments set created_at = now() - interval '3 hours' where id = (select old_id from unstarted);
select public.internal_create_payment('alice', 4);
select public.internal_attach_payment_ref((public.internal_create_payment('alice', 1)).id, 'cs_test_open');
update public.payments set created_at = now() - interval '3 hours' where provider_ref = 'cs_test_open';
select tests.ok(public.internal_expire_unstarted_payments('alice') = 1, 'stale unstarted payment closed');
select tests.ok((select status from public.payments where id = (select old_id from unstarted)) = 'failed', 'unstarted payment marked failed');
select tests.ok((select count(*) from public.payments where user_id = 'alice' and status = 'pending') = 2, 'recent and Stripe-backed payments untouched');
select tests.ok(public.internal_expire_unstarted_payments('alice') = 0 and tests.balance('alice') = 350, 'reconcile is idempotent and never moves coins');
drop table unstarted;
-- Leave no open checkouts behind for the tests below.
update public.payments set status = 'failed' where user_id = 'alice' and status = 'pending';
drop table retry_ids;
select tests.ok((select count(*) from public.coin_transactions where user_id = 'alice' and kind = 'purchase') = 1, 'one purchase ledger row');
-- Money path allocations sum to the amount paid.
select tests.ok((select sum(amount) from public.platform_ledger where ref_id = (select id::text from public.payments where provider_ref = 'cs_test_1')) = 50000, 'allocations sum to amount');
-- Tampered amount is rejected.
select public.internal_attach_payment_ref((public.internal_create_payment('alice', 1)).id, 'cs_test_bad');
select tests.ok(not (public.internal_credit_payment('cs_test_bad', 'pi_bad', 1, 'pkr') ->> 'credited')::boolean, 'amount mismatch rejected');
select tests.ok(tests.balance('alice') = 350, 'mismatch credits nothing');

-- 4b. Regional pricing: a buyer only gets their own region's packages. Region
-- comes from the frozen sign-up country, so editing profiles.country can't
-- unlock another market's (cheaper) prices.
select tests.fails($$select public.internal_create_payment('alice', (select id from public.coin_packages where region = 'IN' and name = 'Mega'))$$,
  '%invalid_package%', 'PK buyer cannot buy an IN package');
select tests.fails($$select public.internal_create_payment('carol', (select id from public.coin_packages where region = 'PK' and name = 'Mega'))$$,
  '%invalid_package%', 'IN buyer cannot buy a PK package');
select tests.ok((public.internal_create_payment('carol', (select id from public.coin_packages where region = 'IN' and name = 'Starter'))).currency = 'inr',
  'IN buyer pays in INR');
reset role;
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
update public.profiles set country = 'IN' where id = 'alice';
select tests.ok((public.my_region()).code = 'PK', 'editing country does not change region');
select tests.ok(not exists (select 1 from public.coin_packages where region <> 'PK'), 'only own-region packages are listed');
select tests.fails($$update public.profiles set signup_country = 'IN' where id = 'alice'$$, '%permission denied%', 'sign-up country not client-writable');
update public.profiles set country = 'PK' where id = 'alice';
reset role;

---------------------------------------------------------------------------------------
-- 5. A duplicated gift request cannot double-charge
---------------------------------------------------------------------------------------
-- A cover picture is required to go live; hosts set it only from their own storage folder.
update public.platform_settings set value = value || '{"covers_base": "https://cdn.test/covers"}' where key = 'media';
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.fails($$select public.go_live('Bob live', 'music')$$, '%cover_required%', 'go live without a cover');
select tests.fails($$select public.set_room_cover('carol/pic.jpg')$$, '%invalid_cover%', 'cover from another user folder');
select tests.fails($$select public.set_room_cover('bob/../carol/pic.jpg')$$, '%invalid_cover%', 'cover path traversal');
select tests.fails($$select public.set_room_cover('bob/pic.exe')$$, '%invalid_cover%', 'cover wrong type');
select tests.fails($$update public.rooms set cover_url = 'https://evil.test/x.jpg' where host_id = 'bob'$$, '%permission denied%', 'client writes cover_url');
select tests.ok((public.set_room_cover('bob/cover-1.jpg')).cover_url = 'https://cdn.test/covers/bob/cover-1.jpg', 'host sets own cover');
select public.go_live('Bob live', 'music');
reset role;
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.set_room_cover('alice/a.jpg')$$, '%not_a_host%', 'non-host sets cover');
reset role;

select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
-- Heart (id 3) = 10 coins x 2
select public.send_gift((select id from public.rooms where host_id = 'bob'), 3, 2, 'gift-key-0001');
select public.send_gift((select id from public.rooms where host_id = 'bob'), 3, 2, 'gift-key-0001');
select tests.ok(tests.balance('alice') = 330, 'duplicate gift charged once');
select tests.ok((select count(*) from public.gifts where sender_id = 'alice') = 1, 'one gift row');
select tests.fails($$select public.send_gift((select id from public.rooms where host_id = 'bob'), 8, 1, 'gift-key-0002')$$, '%insufficient_coins%', 'cannot overspend');
select tests.fails($$select public.send_gift((select id from public.rooms where host_id = 'carol'), 3, 1, 'gift-key-0003')$$, '%room_not_live%', 'gift to offline room');
select tests.fails($$select public.send_gift((select id from public.rooms where host_id = 'bob'), 3, 0, 'gift-key-0004')$$, '%invalid_quantity%', 'zero quantity');
select tests.fails($$select public.send_gift((select id from public.rooms where host_id = 'bob'), 3, -5, 'gift-key-0005')$$, '%invalid_quantity%', 'negative quantity');
reset role;
select tests.ok((select host_share from public.gifts where idempotency_key = 'gift-key-0001') = 18, 'host gets 90%');
select tests.ok((select owner_share + stream_share from public.gifts where idempotency_key = 'gift-key-0001') = 2, 'owner+stream 10%');
select tests.ok((select balance from public.creator_earnings where host_id = 'bob') = 5018, 'host earnings credited');

-- Hosts cannot gift themselves.
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.fails($$select public.send_gift((select id from public.rooms where host_id = 'bob'), 1, 1, 'gift-self-01')$$, '%cannot_gift_self%', 'host gifts own room');
reset role;

---------------------------------------------------------------------------------------
-- Room admins: max 5, host-only management, active only while live, followers only
---------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.fails($$select public.set_room_admin('m1', true)$$, '%must_follow_host%', 'non-follower cannot be made room admin');
reset role;
insert into public.follows (follower_id, followee_id)
  select u, 'bob' from unnest(array['alice', 'm1', 'm2', 'm3', 'm4', 'm5']) u on conflict do nothing;
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select public.set_room_admin('alice', true);
select public.set_room_admin('alice', true); -- re-adding an existing admin is a no-op
select public.set_room_admin('m1', true); select public.set_room_admin('m2', true);
select public.set_room_admin('m3', true); select public.set_room_admin('m4', true);
select tests.fails($$select public.set_room_admin('m5', true)$$, '%room_admin_limit%', 'sixth room admin');
reset role;

select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select public.room_moderate((select id from public.rooms where host_id = 'bob'), 'frank', 'mute', 10);
select tests.fails($$select public.room_moderate((select id from public.rooms where host_id = 'bob'), 'bob', 'kick')$$, '%cannot_moderate_host%', 'admin vs host');
select tests.fails($$select public.room_moderate((select id from public.rooms where host_id = 'bob'), 'm1', 'kick')$$, '%cannot_moderate_admin%', 'admin vs admin');
select tests.fails($$select public.set_room_admin('frank', true)$$, '%not_a_host%', 'non-host adds admin');
reset role;

-- Live control: pin, goal, stats and managers are the host's alone; viewers read pin and goal.
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.ok(public.set_room_pin('Live every night 9 pm') = 'Live every night 9 pm', 'the host pins a message');
select tests.fails($$select public.set_room_pin(repeat('x', 121))$$, '%invalid_text%', 'a pinned message is at most 120 characters');
select public.set_room_goal('New mic', 50000);
select tests.fails($$select public.set_room_goal('New mic', 0)$$, '%invalid_amount%', 'a goal needs a real target');
select tests.ok((public.host_live_stats() ? 'top'), 'the host sees live stats');
select tests.ok(jsonb_array_length(public.my_room_admins()) = 5, 'the host sees their room managers');
select tests.fails($$select public.set_room_admin_by_number(99999999999, true)$$, '%user_not_found%', 'managers are added by a real ID');
reset role;
select set_config('request.jwt.claims', '{"sub":"frank"}', false);
set role authenticated;
select tests.fails($$select public.set_room_pin('hijack')$$, '%not_a_host%', 'only hosts pin messages');
select tests.fails($$select public.set_room_goal('x', 10)$$, '%not_a_host%', 'only hosts set goals');
select tests.fails($$select public.host_live_stats()$$, '%not_a_host%', 'live stats are the host''s');
select tests.fails($$select public.my_room_admins()$$, '%not_a_host%', 'the managers list is the host''s');
select tests.ok((public.room_live_extras((select id from public.rooms where host_id = 'bob')) ->> 'pinned_message') = 'Live every night 9 pm', 'viewers see the pinned message');
select tests.ok((public.room_live_extras((select id from public.rooms where host_id = 'bob')) -> 'goal' ->> 'target')::bigint = 50000, 'viewers see the goal');
reset role;
select tests.ok(not has_function_privilege('anon', 'public.room_live_extras(uuid)', 'execute'), 'signed-out callers cannot read live extras');
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select public.set_room_goal(null, null);
select tests.ok((public.room_live_extras((select id from public.rooms where host_id = 'bob')) -> 'goal') = 'null'::jsonb, 'the host clears the goal');
select tests.ok(public.set_room_pin('') is null, 'the host unpins');
reset role;

-- Chat: muted user blocked; anti-spam; word filter.
select set_config('request.jwt.claims', '{"sub":"frank"}', false);
set role authenticated;
select tests.fails($$select public.send_chat_message((select id from public.rooms where host_id = 'bob'), 'hello')$$, '%muted_in_room%', 'muted chat');
reset role;
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$insert into public.messages (room_id, sender_id, body) values ((select id from public.rooms where host_id = 'bob'), 'alice', 'x')$$, '%permission denied%', 'direct chat insert');
select tests.ok((public.send_chat_message((select id from public.rooms where host_id = 'bob'), 'you idiot')).body = 'you *****', 'word masked');
select tests.fails($$select public.send_chat_message((select id from public.rooms where host_id = 'bob'), 'visit spam-link.example now')$$, '%message_blocked%', 'blocked term');
select public.send_chat_message((select id from public.rooms where host_id = 'bob'), 'm2');
select public.send_chat_message((select id from public.rooms where host_id = 'bob'), 'm3');
select public.send_chat_message((select id from public.rooms where host_id = 'bob'), 'm4');
select public.send_chat_message((select id from public.rooms where host_id = 'bob'), 'm5');
select tests.fails($$select public.send_chat_message((select id from public.rooms where host_id = 'bob'), 'm6')$$, '%slow_down%', 'rate limit');
reset role;
select tests.ok((select count(*) from public.ai_jobs where kind = 'moderate_message') = 5, 'chat enqueued for AI moderation');

-- Room admins lose powers once the host is offline.
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select public.end_live();
reset role;
select tests.ok((select count(*) from public.ai_jobs where kind = 'creator_assist') = 1, 'stream end enqueues creator assist');
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.room_moderate((select id from public.rooms where host_id = 'bob'), 'frank', 'unmute')$$, '%forbidden%', 'room admin inactive while offline');
reset role;

---------------------------------------------------------------------------------------
-- Chargebacks: freeze during dispute, lost -> reverse + flag
---------------------------------------------------------------------------------------
set role service_role;
select public.internal_dispute_payment('pi_1', 'opened');
reset role;
select tests.ok((select frozen from public.wallets where user_id = 'alice'), 'wallet frozen during dispute');
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select public.go_live('Again', 'chat');
reset role;
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.send_gift((select id from public.rooms where host_id = 'bob'), 1, 1, 'gift-frozen-1')$$, '%wallet_frozen%', 'frozen wallet cannot gift');
reset role;
set role service_role;
select public.internal_dispute_payment('pi_1', 'lost');
select tests.ok(not (public.internal_dispute_payment('pi_1', 'lost') ->> 'changed')::boolean, 'dispute lost is idempotent');
reset role;
-- 350 bought, 20 spent: 330 reversed, 20 shortfall absorbed by platform + account flagged.
select tests.ok(tests.balance('alice') = 0, 'coins reversed');
select tests.ok(exists (select 1 from public.moderation_actions where target_user_id = 'alice' and action = 'account_review'), 'account flagged');
select tests.ok(exists (select 1 from public.platform_ledger where bucket = 'chargeback_loss' and amount = -50000), 'platform debited');

---------------------------------------------------------------------------------------
-- Withdrawals: disabled until the coin->PKR rate is set; holds and releases
---------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.fails($$select public.request_withdrawal(1000, '{"type":"bank"}')$$, '%withdrawals_not_configured%', 'rate not set');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.set_platform_setting('withdrawal', '{"pkr_per_coin": 0.5, "min_coins": 1000, "hold_days": 14}');
reset role;
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
-- A refunded/charged-back purchase whose coins were already gifted claws the host's share back.
reset role;
select tests.ok(exists (select 1 from public.earning_entries where host_id = 'bob' and kind = 'chargeback_clawback' and delta < 0),
  'refund of already-gifted coins clawed back the host share');
-- Each gift records the coins clawed from it, exactly the 20-coin shortfall, so a later
-- reversal can't take the same gift again.
select tests.ok((select sum(clawed_coins) from public.gifts where sender_id = 'alice') = 20, 'clawed coins recorded per gift');
select tests.ok(not exists (select 1 from public.gifts where clawed_coins > coins_total), 'never more than the gift');
-- Who charged back, and send keys, are private: clients can read the gift feed but not these.
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.fails($$select clawed_coins from public.gifts limit 1$$, '%permission denied%', 'clawed coins are private');
select tests.fails($$select idempotency_key from public.gifts limit 1$$, '%permission denied%', 'gift send keys are private');
select tests.ok((select count(*) from public.gifts where sender_id = 'alice') > 0, 'gift feed still readable');
select tests.fails($$select public.request_translation(1, 'xx')$$, '%invalid_language%', 'only app languages can be translated');
reset role;
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
-- New gift earnings are held for the dispute window before they can be withdrawn.
select tests.ok((select coalesce(sum(delta), 0) from public.earning_entries where host_id = 'bob' and kind = 'gift') > 0, 'some of them are fresh gift earnings');
select tests.fails($$select public.request_withdrawal((select balance from public.creator_earnings where host_id = 'bob'), '{"type":"easypaisa","account":"03001234567"}')$$, '%insufficient_earnings%', 'fresh gift earnings are held for the dispute window');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.set_platform_setting('withdrawal', '{"pkr_per_coin": 0.5, "min_coins": 1000, "hold_days": 0}');
reset role;
-- Withdrawals only where the host's region supports them (IN does not).
select set_config('request.jwt.claims', '{"sub":"carol"}', false);
set role authenticated;
select tests.fails($$select public.request_withdrawal(1000, '{"type":"easypaisa","account":"03001234567"}')$$, '%withdrawals_unavailable%', 'region without withdrawals');
reset role;
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.fails($$select public.request_withdrawal(999999, '{"type":"bank","account":"PK36SCBL0000001123456702"}')$$, '%insufficient_earnings%', 'overdraw earnings');
select tests.fails($$select public.request_withdrawal(10, '{"type":"bank","account":"PK36SCBL0000001123456702"}')$$, '%below_minimum%', 'below minimum');
select tests.fails($$select public.request_withdrawal(2000, '{"type":"crypto","account":"03001234567"}')$$, '%invalid_payout_method%', 'unknown payout type');
select tests.fails($$select public.request_withdrawal(2000, '{"type":"bank"}')$$, '%invalid_payout_method%', 'payout without account');
select tests.fails($$select public.request_withdrawal(2000, '{"account":"03001234567"}')$$, '%invalid_payout_method%', 'payout without a type');
select public.request_withdrawal(2000, '{"type":"easypaisa","account":"03001234567"}');
select tests.ok((select balance = 3000 and held = 2000 from public.creator_earnings where host_id = 'bob'), 'coins held');
select tests.ok((select amount_minor from public.withdrawals where host_id = 'bob') = 100000, '2000 coins * 0.5 PKR = 1000.00 PKR');
select tests.fails($$select public.review_withdrawal((select id from public.withdrawals where host_id = 'bob'), true)$$, '%forbidden%', 'host approves own withdrawal');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.review_withdrawal((select id from public.withdrawals where host_id = 'bob'), false, 'Verify account');
reset role;
select tests.ok((select balance = 5000 and held = 0 from public.creator_earnings where host_id = 'bob'), 'rejected withdrawal released');
-- An approved withdrawal whose payout failed can be rejected: the coins go back to the host.
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select public.request_withdrawal(2000, '{"type":"easypaisa","account":"03001234567"}');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.review_withdrawal((select id from public.withdrawals where host_id = 'bob' and status = 'requested'), true);
reset role;
select tests.ok((select balance = 3000 and held = 0 from public.creator_earnings where host_id = 'bob'), 'approved withdrawal leaves the balance');
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.review_withdrawal((select id from public.withdrawals where host_id = 'bob' and status = 'approved'), false, 'Payout failed');
select tests.fails($$select public.review_withdrawal((select id from public.withdrawals where host_id = 'bob' and status = 'rejected' order by updated_at desc limit 1), false)$$, '%not_found%', 'a rejected withdrawal cannot be rejected twice');
reset role;
select tests.ok((select balance = 5000 and held = 0 from public.creator_earnings where host_id = 'bob'), 'failed payout returned to the host');

---------------------------------------------------------------------------------------
-- Automatic payouts: small withdrawals to an already-paid account are approved and sent with no
-- admin; only payouts-send (service role + the database's secret) can take and settle them.
---------------------------------------------------------------------------------------
insert into private.payout_config (url, secret) values ('http://payouts.invalid', 'test-payout-secret-0123456789abcdef');
create function tests.bob_w(p_status text) returns uuid language sql security definer
as $$ select id from public.withdrawals where host_id = 'bob' and status = p_status order by created_at desc limit 1 $$;
grant execute on function tests.bob_w(text) to authenticated, service_role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.set_platform_setting('payouts', '{"auto": true, "provider": "test", "max_auto_pkr": 25000, "daily_auto_pkr": 1500, "max_attempts": 2}');
reset role;
-- First payout to an account: a person checks it.
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.ok((public.request_withdrawal(1000, '{"type":"easypaisa","account":"03001234567"}')).status = 'requested', 'a new payout account waits for an owner');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.review_withdrawal(tests.bob_w('requested'), true);
select tests.fails($$select public.mark_withdrawal_paid(tests.bob_w('approved'), '  ')$$, '%invalid_ref%', 'a payout needs a real reference');
select public.mark_withdrawal_paid(tests.bob_w('approved'), 'manual-1');
reset role;
-- Same account again: approved automatically, beans leave the balance at once.
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.ok((select status = 'approved' and auto from public.request_withdrawal(1000, '{"type":"easypaisa","account":"03001234567"}')), 'a known account is approved automatically');
select tests.ok((select balance = 3000 and held = 0 from public.creator_earnings where host_id = 'bob'), 'auto-approved beans leave the balance');
select tests.fails($$select public.internal_claim_payouts(null, 'bob')$$, '%permission denied%', 'hosts cannot take payouts');
select tests.fails($$select public.internal_payout_result(tests.bob_w('approved'), true, 'x', null, false)$$, '%permission denied%', 'hosts cannot mark payouts sent');
reset role;
set role service_role;
select tests.fails($$select public.internal_claim_payouts('wrong-secret-wrong-secret-0000', null)$$, '%forbidden%', 'the wrong secret takes nothing');
select tests.fails($$select public.internal_claim_payouts(null, null)$$, '%forbidden%', 'no secret and no host takes nothing');
select tests.ok((select count(*) from public.internal_claim_payouts('test-payout-secret-0123456789abcdef', null)) = 1, 'payouts-send takes the queued payout');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.fails($$select public.review_withdrawal(tests.bob_w('sending'), false)$$, '%not_found%', 'a payout being sent cannot be rejected');
select tests.fails($$select public.mark_withdrawal_paid(tests.bob_w('sending'), 'x')$$, '%not_found%', 'a payout being sent cannot be marked paid by hand');
reset role;
set role service_role;
select public.internal_payout_result(tests.bob_w('sending'), false, null, 'timeout', true);
reset role;
select tests.ok((select status = 'approved' and auto and payout_attempts = 1 from public.withdrawals where id = tests.bob_w('approved')), 'a temporary failure goes back in the queue');
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.fails($$select public.review_withdrawal(tests.bob_w('approved'), false)$$, '%not_found%', 'a payout the provider was asked about cannot be rejected');
reset role;
set role service_role;
select tests.ok((select count(*) from public.internal_claim_payouts(null, 'bob')) = 1, 'the host''s Earnings screen can wake its own payout');
select public.internal_payout_result(tests.bob_w('sending'), false, null, 'timeout', true);
reset role;
select tests.ok((select not auto and payout_error = 'timeout' from public.withdrawals where id = tests.bob_w('approved')), 'out of tries: handed to the owner');
select tests.ok(exists (select 1 from public.notifications where user_id = 'bob' and title = 'Withdrawal delayed'), 'the host is told about the delay');
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.fails($$select public.mark_withdrawal_paid(tests.bob_w('approved'), 'x')$$, '%not_found%', 'an unanswered payout is only retried, never paid twice by hand');
select public.retry_payout(tests.bob_w('approved'));
reset role;
set role service_role;
select tests.ok((select count(*) from public.internal_claim_payouts('test-payout-secret-0123456789abcdef', null)) = 1, 'a retried payout is taken again');
select tests.fails($$select public.internal_payout_result(tests.bob_w('sending'), true, '', null, false)$$, '%invalid_ref%', 'a sent payout needs the provider''s reference');
select public.internal_payout_result(tests.bob_w('sending'), true, 'prov-1', null, false);
reset role;
select tests.ok((select payout_ref = 'prov-1' from public.withdrawals where id = tests.bob_w('paid')), 'paid with the provider''s reference');
-- Daily limit (1,500 PKR): 500 already sent automatically today, 1,001 more waits for an owner.
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.ok((public.request_withdrawal(2002, '{"type":"easypaisa","account":"03001234567"}')).status = 'requested', 'over the daily automatic limit waits for an owner');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.review_withdrawal(tests.bob_w('requested'), false, 'test');
reset role;
-- A refusal (nothing sent) lets the owner reject it and return the beans.
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.ok((public.request_withdrawal(1000, '{"type":"easypaisa","account":"03001234567"}')).auto, 'queued automatically');
reset role;
set role service_role;
select count(*) from public.internal_claim_payouts('test-payout-secret-0123456789abcdef', null);
select public.internal_payout_result(tests.bob_w('sending'), false, null, 'invalid_account', false);
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.review_withdrawal(tests.bob_w('approved'), false, 'Account refused');
reset role;
select tests.ok((select balance = 3000 and held = 0 from public.creator_earnings where host_id = 'bob'), 'refused payout returned to the host');
-- A refusal after an unanswered try: the provider may still pay the first one, so only a retry is allowed.
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select public.request_withdrawal(1000, '{"type":"easypaisa","account":"03001234567"}');
reset role;
set role service_role;
select count(*) from public.internal_claim_payouts('test-payout-secret-0123456789abcdef', null);
select public.internal_payout_result(tests.bob_w('sending'), false, null, 'timeout', true);
select count(*) from public.internal_claim_payouts('test-payout-secret-0123456789abcdef', null);
select public.internal_payout_result(tests.bob_w('sending'), false, null, 'limit_exceeded', false);
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.fails($$select public.review_withdrawal(tests.bob_w('approved'), false)$$, '%not_found%', 'refused after an unanswered try: no reject');
select tests.fails($$select public.mark_withdrawal_paid(tests.bob_w('approved'), 'x')$$, '%not_found%', 'refused after an unanswered try: no paying by hand');
select public.retry_payout(tests.bob_w('approved'));
reset role;
set role service_role;
select count(*) from public.internal_claim_payouts('test-payout-secret-0123456789abcdef', null);
select public.internal_payout_result(tests.bob_w('sending'), true, 'prov-2', null, false);
reset role;
-- The same account typed with spaces and dashes is still the known account.
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.ok((public.request_withdrawal(1000, '{"type":"easypaisa","account":"0300 123-4567"}')).auto, 'a known account in another format is still trusted');
reset role;
set role service_role;
select count(*) from public.internal_claim_payouts('test-payout-secret-0123456789abcdef', null);
select public.internal_payout_result(tests.bob_w('sending'), true, 'prov-3', null, false);
reset role;
select tests.ok((select balance = 1000 and held = 0 from public.creator_earnings where host_id = 'bob'), 'paid payouts leave the balance');
-- A host under review is never paid automatically.
insert into public.moderation_actions (target_user_id, action, reason, source) values ('bob', 'account_review', 'test', 'system');
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.ok((public.request_withdrawal(1000, '{"type":"easypaisa","account":"03001234567"}')).status = 'requested', 'a host under review waits for an owner');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.review_withdrawal(tests.bob_w('requested'), false, 'test');
select public.set_platform_setting('payouts', '{"auto": false, "provider": null, "max_auto_pkr": 25000, "daily_auto_pkr": 100000, "max_attempts": 3}');
reset role;
delete from public.moderation_actions where target_user_id = 'bob' and reason = 'test';
-- A payout still queued for automatic sending can't also be paid by hand or rejected; one stuck
-- after its last try goes to the owner (audited, host told) and is never taken again by itself.
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.set_platform_setting('payouts', '{"auto": true, "provider": "test", "max_auto_pkr": 25000, "daily_auto_pkr": 100000, "max_attempts": 2}');
reset role;
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.ok((public.request_withdrawal(1000, '{"type":"easypaisa","account":"+92 300 1234567"}')).auto, 'the known account with +92 is still trusted');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.fails($$select public.mark_withdrawal_paid(tests.bob_w('approved'), 'x')$$, '%not_found%', 'a queued automatic payout cannot be paid by hand');
select tests.fails($$select public.review_withdrawal(tests.bob_w('approved'), false)$$, '%not_found%', 'a queued automatic payout cannot be rejected');
reset role;
update public.withdrawals set status = 'sending', payout_attempts = 2, sending_since = now() - interval '1 hour' where id = tests.bob_w('approved');
set role service_role;
select tests.ok((select count(*) from public.internal_claim_payouts('test-payout-secret-0123456789abcdef', null)) = 0, 'a payout stuck after its last try is not taken again');
reset role;
select tests.ok((select status = 'approved' and not auto and payout_error = 'no_answer_from_provider' from public.withdrawals where id = tests.bob_w('approved')), 'it goes to the owner');
select tests.ok(exists (select 1 from public.audit_logs where action = 'withdrawal_payout_failed' and target_id = tests.bob_w('approved')::text and details ->> 'error' = 'no_answer_from_provider'), 'the hand-over is audited');
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.fails($$select public.review_withdrawal(tests.bob_w('approved'), false)$$, '%not_found%', 'an unanswered payout cannot be rejected');
select public.retry_payout(tests.bob_w('approved'));
reset role;
set role service_role;
select tests.ok((select count(*) from public.internal_claim_payouts('test-payout-secret-0123456789abcdef', null)) = 1, 'a retried payout is taken again');
select public.internal_payout_result(tests.bob_w('sending'), true, 'prov-4', null, false);
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.set_platform_setting('payouts', '{"auto": false, "provider": null, "max_auto_pkr": 25000, "daily_auto_pkr": 100000, "max_attempts": 3}');
reset role;

---------------------------------------------------------------------------------------
-- AI trust boundary: proposals need owner approval
---------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.internal_ai_moderation('frank', 'warning', 'x')$$, '%permission denied%', 'client calls AI internals');
select tests.ok((select count(*) from public.ai_jobs) = 0, 'ai_jobs hidden from users');
reset role;
select set_config('request.jwt.claims', '{}', false);
set role service_role;
select public.internal_ai_moderation('frank', 'warning', 'Spam in chat');
select tests.fails($$select public.internal_ai_moderation('frank', 'temp_ban', 'x')$$, '%ai_action_requires_approval%', 'AI cannot ban directly');
insert into public.ai_actions (agent, action_type, target_user_id, rationale, params)
  values ('fraud', 'temp_ban', 'frank', 'Self-gifting ring', '{"hours": 24}');
select tests.fails($$select public.internal_execute_ai_action((select max(id) from public.ai_actions))$$, '%not_approved%', 'unapproved AI action');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.review_ai_action((select max(id) from public.ai_actions), true);
reset role;
set role service_role;
select public.internal_execute_ai_action((select max(id) from public.ai_actions));
reset role;
select tests.ok(public.user_status('frank') = 'banned', 'approved AI ban executed');
select tests.ok((select count(*) from public.audit_logs where action = 'moderation_temp_ban' and actor_kind = 'ai') = 1, 'AI action audited');

-- Rankings callable and correct.
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.ok((select subject_id from public.get_rankings('creator', 'week') where rank = 1) = 'bob', 'creator ranking');
reset role;

-- Agency codes are 4 digits; the portal shows only the caller's agency; money only to admins.
select tests.ok((select bool_and(code ~ '^[1-9][0-9]{3}$') from public.agencies), 'agency codes are 4 digits');
select tests.ok((select count(distinct code) = count(*) from public.agencies), 'agency codes unique');
select set_config('request.jwt.claims', '{"sub":"dave"}', false);
set role authenticated;
select tests.ok((public.agency_portal() -> 'agency' ->> 'name') = 'Agency A', 'agency admin opens own portal');
select tests.ok((public.agency_portal() -> 'stats' ->> 'earnings_lifetime')::bigint = (select lifetime from public.creator_earnings where host_id = 'bob'), 'agency admin sees host earnings');
select tests.ok(jsonb_array_length(public.agency_portal() -> 'hosts') = 1, 'portal lists only own hosts');
select tests.fails($$select public.agency_portal(tests.agency('Agency B'))$$, '%not_agency_member%', 'agency admin opens another agency portal');
select tests.fails($$select public.create_agency_by_user_number('Mine', 12345678)$$, '%forbidden%', 'agency admin creates agency');
reset role;
select set_config('request.jwt.claims', '{"sub":"agent_a"}', false);
set role authenticated;
select tests.ok(public.agency_portal() -> 'stats' -> 'earnings_lifetime' = 'null'::jsonb, 'agent does not see money');
reset role;
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.agency_portal()$$, '%not_agency_member%', 'non-member opens portal');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.ok((public.create_agency_by_user_number('Karachi Crew', (select user_number from public.profiles where id = 'frank')::int)).code ~ '^[1-9][0-9]{3}$', 'owner creates agency by user ID');
select tests.fails($$select public.create_agency_by_user_number('Again', (select user_number from public.profiles where id = 'frank')::int)$$, '%already_in_agency%', 'manager already in an agency');
select tests.fails($$select public.create_agency_by_user_number('Ghost', 1)$$, '%user_not_found%', 'unknown user ID');
reset role;
select tests.ok((select role from public.profiles where id = 'frank') = 'AGENCY_ADMIN', 'new agency manager becomes agency admin');
-- Agency codes are permanent (no one can change them) and each owner has one agency.
select tests.fails($$update public.agencies set code = '1234' where name = 'Agency A'$$, '%agency_code_permanent%', 'agency code cannot change');
select tests.ok(not exists (select 1 from pg_proc where proname = 'regenerate_agency_code'), 'no code rotation RPC');
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.fails($$select public.create_agency('Second agency', 'dave')$$, '%agencies_one_per_owner%', 'one agency per owner');
reset role;

---------------------------------------------------------------------------------------
-- Engagement events & media: no client writes to scores, events or processing state
---------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.upsert_event(null, 'My event', null, 'gifting', null, now(), now() + interval '1 day', null, '[]', true)$$,
  '%forbidden%', 'users cannot create events');
select tests.fails($$insert into public.event_scores (event_id, user_id, role, score) select id, 'alice', 'gifter', 999999 from public.events limit 1$$,
  '%permission denied%', 'users cannot write event scores');
select tests.fails($$select public.internal_finalize_due_events()$$, '%permission denied%', 'users cannot finalize events');
select tests.fails($$select public.internal_media_ready(gen_random_uuid(), 'x/master.m3u8', null, '[]')$$, '%permission denied%', 'users cannot mark media processed');
select tests.fails($$select public.internal_register_live_recording('room_x', 'EG_x', 'alice/x.mp4')$$, '%permission denied%', 'users cannot register recordings');
reset role;
-- Signed-out callers can't reach admin RPCs at all (security advisor 0028).
select tests.ok(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  -- check_request_ip() is the IP-block check the API runs before every request, signed in or not.
  where n.nspname = 'public' and p.proname not in ('my_region', 'check_request_ip') and has_function_privilege('anon', p.oid, 'execute')),
  'anon can execute no public function except my_region() and check_request_ip()');

---------------------------------------------------------------------------------------
-- Verified IDs pinned on Home: only the owner verifies and pins; everyone can read pins
---------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.set_profile_verified('alice', true)$$, '%permission denied%', 'nobody gives the blue tick by hand (only the ID check does)');
select tests.fails($$select public.set_profile_pinned('alice', true)$$, '%forbidden%', 'users cannot pin themselves');
select tests.fails($$insert into public.pinned_profiles (user_id) values ('alice')$$, '%permission denied%', 'users cannot write pins');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.fails($$select public.set_profile_pinned('nobody', true)$$, '%user_not_found%', 'only real accounts can be pinned');
select tests.fails($$select public.set_profile_pinned('frank', true)$$, '%account_restricted%', 'banned accounts cannot be pinned');
select public.set_profile_pinned('dave', true, 1); -- no verified tick needed
select tests.fails($$select public.set_profile_verified('dave', true)$$, '%permission denied%', 'not even the owner gives the blue tick by hand');
reset role;
select tests.ok((select owner_verified_at is null and verified_at is null from public.profiles where id = 'dave'), 'pinning gives no tick');
select tests.ok(exists (select 1 from public.pinned_profiles where user_id = 'dave'), 'frank is pinned');
select tests.ok(has_column_privilege('anon', 'public.pinned_profiles', 'user_id', 'select'), 'pins are public');
-- Covers: only the owner picks one, by name, for a pinned ID; up to 25 pins show on Home.
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.set_pinned_cover('dave', 'galaxy')$$, '%forbidden%', 'users cannot pick a pinned cover');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.fails($$select public.set_pinned_cover('dave', 'https://evil.example/x.jpg')$$, '%invalid_cover%', 'covers are names from the app''s own set, not URLs');
select tests.fails($$select public.set_pinned_cover('carol', 'galaxy')$$, '%not_pinned%', 'only pinned IDs get a Home cover');
select public.set_pinned_cover('dave', 'galaxy');
reset role;
select tests.ok((select cover = 'galaxy' from public.pinned_profiles where user_id = 'dave'), 'the owner picked a cover');
select tests.ok(has_column_privilege('anon', 'public.pinned_profiles', 'cover', 'select'), 'covers are public');
insert into public.profiles (id, username) select 'pin' || g, 'pin' || g from generate_series(1, 27) g;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.set_profile_pinned('pin' || g, true) from generate_series(1, 26) g;
select tests.fails($$select public.set_profile_pinned('pin27', true)$$, '%pin_limit%', 'at most 27 IDs on Home');
select public.set_profile_pinned('pin' || g, false) from generate_series(1, 26) g;
reset role;
delete from public.profiles where id like 'pin%' and id ~ '^pin[0-9]+$';
-- Official brand accounts: only the owner makes them; they carry the Official flag, get a real ID,
-- can be pinned, and nobody can give themselves the flag.
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.create_official_account('Zynalive Music')$$, '%forbidden%', 'users cannot create official accounts');
select tests.fails($$update public.profiles set is_official = true where id = 'alice'$$, '%permission denied%', 'users cannot mark themselves official');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.fails($$select public.create_official_account('Zynalive Music', null, 'javascript:alert(1)')$$, '%invalid_photo%', 'official avatars are https URLs');
create temp table oa as select public.create_official_account('Zynalive Music & Beats Channel', 'Music lives') as r;
select public.set_profile_pinned((select r ->> 'id' from oa), true, 50);
reset role;
select tests.ok((select is_official and user_number between 10000000 and 99999999 and username ~ '^[a-z0-9_.]{3,24}$'
                 from public.profiles where id = (select r ->> 'id' from oa)), 'official account has the flag, a real ID and a valid username');
select tests.ok(exists (select 1 from public.pinned_profiles where user_id = (select r ->> 'id' from oa)), 'official accounts can be pinned');
select tests.ok(has_column_privilege('anon', 'public.profiles', 'is_official', 'select'), 'the Official flag is public');
delete from public.pinned_profiles where user_id = (select r ->> 'id' from oa);
drop table oa;
-- Test accounts: owner-only, flagged, and pinned in their own 25 places beyond the 27.
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.create_test_account('Test 01')$$, '%forbidden%', 'users cannot create test accounts');
select tests.fails($$update public.profiles set is_test = true where id = 'alice'$$, '%permission denied%', 'users cannot flag themselves as test');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
create temp table ta as select public.create_test_account('Test ' || lpad(g::text, 2, '0')) as r from generate_series(1, 26) g;
select public.set_profile_pinned(r ->> 'id', true, 200) from (select r from ta order by r ->> 'name' limit 25) x;
select tests.fails($$select public.set_profile_pinned((select r ->> 'id' from ta order by r ->> 'name' desc limit 1), true)$$, '%pin_limit%', 'at most 25 test IDs on Home');
reset role;
select tests.ok((select count(*) = 26 from public.profiles where is_test and user_number between 10000000 and 99999999), 'test accounts get real IDs and the flag');
select tests.ok(has_column_privilege('anon', 'public.profiles', 'is_test', 'select'), 'the TEST flag is public');
delete from public.pinned_profiles where user_id in (select r ->> 'id' from ta);
drop table ta;
-- The live cover is separate from the profile (20261105040000): a new room starts with the profile
-- picture, but later profile changes don't touch it, and a Go Live cover doesn't join the gallery.
insert into public.profiles (id, username, avatar_url) values ('lc_host', 'lc_host', 'https://cdn.test/avatars/lc_host/a.jpg');
insert into public.hosts (user_id) values ('lc_host');
insert into public.rooms (host_id) values ('lc_host');
select tests.ok((select cover_url from public.rooms where host_id = 'lc_host') = 'https://cdn.test/avatars/lc_host/a.jpg', 'a new room starts with the profile picture as cover');
insert into public.profile_photos (user_id, path, url, position) values ('lc_host', 'lc_host/p1.jpg', 'https://cdn.test/avatars/lc_host/p1.jpg', 0);
select tests.ok((select cover_url from public.rooms where host_id = 'lc_host') = 'https://cdn.test/avatars/lc_host/a.jpg', 'adding a profile photo does not change the live cover');
select set_config('request.jwt.claims', '{"sub":"lc_host"}', false);
set role authenticated;
select public.set_room_cover('lc_host/cover-9.jpg');
reset role;
select tests.ok((select cover_url from public.rooms where host_id = 'lc_host') like '%covers/lc_host/cover-9.jpg', 'the Go Live cover sets the live cover');
select tests.ok(not exists (select 1 from public.profile_photos where user_id = 'lc_host' and path like 'covers/%'), 'a Go Live cover does not join the profile gallery');
delete from public.profile_photos where user_id = 'lc_host';
update public.profiles set avatar_url = 'https://cdn.test/avatars/lc_host/b.jpg' where id = 'lc_host';
select tests.ok((select cover_url from public.rooms where host_id = 'lc_host') like '%covers/lc_host/cover-9.jpg', 'changing the profile picture keeps the live cover');
select tests.ok(exists (select 1 from public.pinned_profiles where user_id = 'dave'), 'the Home pin stays');

---------------------------------------------------------------------------------------
-- Blocking works both ways; a ban clears the owner tick and pin; disputes unfreeze
---------------------------------------------------------------------------------------
insert into public.follows (follower_id, followee_id) values ('carol', 'frank'), ('frank', 'carol') on conflict do nothing;
select set_config('request.jwt.claims', '{"sub":"carol"}', false);
set role authenticated;
select public.block_user('frank');
select tests.fails($$select public.send_direct_message('frank', 'hi')$$, '%blocked%', 'the blocker cannot message the blocked person either');
select tests.fails($$insert into public.follows (follower_id, followee_id) values ('carol', 'frank')$$, '%row-level security%', 'no following someone you blocked');
reset role;
select tests.ok(not exists (select 1 from public.follows where (follower_id = 'carol' and followee_id = 'frank') or (follower_id = 'frank' and followee_id = 'carol')), 'blocking removes follows both ways');

insert into public.profiles (id, username, owner_verified_at) values ('pin_ban', 'pin_ban', now());
insert into public.pinned_profiles (user_id) values ('pin_ban');
update public.profiles set status = 'banned' where id = 'pin_ban';
select tests.ok(not exists (select 1 from public.pinned_profiles where user_id = 'pin_ban')
  and (select owner_verified_at is null from public.profiles where id = 'pin_ban'), 'a ban clears the owner tick and Home pin');

select public.internal_attach_payment_ref((public.internal_create_payment('alice', 1)).id, 'cs_dispute_close');
select (public.internal_credit_payment('cs_dispute_close', 'pi_close', (select price_minor from public.coin_packages where id = 1), (select currency from public.coin_packages where id = 1)));
select public.internal_dispute_payment('pi_close', 'opened');
select tests.ok((select frozen from public.wallets where user_id = 'alice'), 'dispute freezes the wallet');
select public.internal_dispute_payment('pi_close', 'closed');
select tests.ok(not (select frozen from public.wallets where user_id = 'alice'), 'an inquiry closed in our favour unfreezes the wallet');

---------------------------------------------------------------------------------------
-- Profile frames: priced by the server, charged once, owned and worn only through RPCs
---------------------------------------------------------------------------------------
insert into public.profiles (id, username) values ('framer', 'framer');
select private.lock_wallet('framer');
select private.apply_coin_delta('framer', 1000, 'adjustment', 'test', 'framer', 'test-framer-coins');
select set_config('request.jwt.claims', '{"sub":"framer"}', false);
set role authenticated;
select tests.fails($$select public.equip_frame('rose_gold')$$, '%frame_not_owned%', 'cannot wear a frame you do not own');
select tests.fails($$insert into public.user_frames (user_id, frame_id) values ('framer', 'diamond')$$, '%permission denied%', 'no direct frame grants');
select tests.fails($$insert into public.frame_purchases (user_id, frame_id, coins, idempotency_key) values ('framer', 'diamond', 1, 'fake-purchase')$$, '%permission denied%', 'no fake purchases');
select tests.fails($$update public.profiles set active_frame_id = 'diamond' where id = 'framer'$$, '%permission denied%', 'no wearing a frame by direct update');
select tests.fails($$update public.frame_catalog set coin_price = 1 where id = 'diamond'$$, '%permission denied%', 'clients cannot change frame prices');
select tests.fails($$select public.buy_frame('diamond', 'frame-key-0001')$$, '%insufficient_coins%', 'cannot buy a frame you cannot afford');
select tests.fails($$select public.buy_frame('no_such_frame', 'frame-key-0009')$$, '%invalid_frame%', 'unknown frame');
select public.buy_frame('rose_gold', 'frame-key-0002');
select public.buy_frame('rose_gold', 'frame-key-0002');
select tests.ok(tests.balance('framer') = 700, 'frame charged once, at the catalog price');
select tests.ok((select count(*) from public.frame_purchases where user_id = 'framer') = 1, 'a retried purchase returns the first one');
select public.buy_frame('rose_gold', 'frame-key-0003');
select tests.ok(tests.balance('framer') = 400, 'buying a timed frame again charges again');
select tests.ok((select expires_at > now() + interval '59 days' from public.user_frames where user_id = 'framer' and frame_id = 'rose_gold'), 'buying again adds the time');
select public.equip_frame('rose_gold');
select tests.ok((select active_frame_id from public.profiles where id = 'framer') = 'rose_gold', 'a bought frame can be worn');
select public.equip_frame(null);
select tests.ok((select active_frame_id from public.profiles where id = 'framer') is null, 'a frame can be taken off');
reset role;
select tests.ok((select sum(amount) from public.platform_ledger where bucket = 'frame_sales'
  and ref_id in (select id::text from public.frame_purchases where user_id = 'framer')) = 600, 'frame coins booked to the platform ledger');
select tests.ok((select count(*) from public.coin_transactions where user_id = 'framer' and kind = 'frame_purchase') = 2, 'each purchase is in the coin ledger');
update public.wallets set frozen = true where user_id = 'framer';
select set_config('request.jwt.claims', '{"sub":"framer"}', false);
set role authenticated;
select tests.fails($$select public.buy_frame('emerald', 'frame-key-0004')$$, '%wallet_frozen%', 'a frozen wallet cannot buy frames');
reset role;
update public.wallets set frozen = false where user_id = 'framer';
update public.user_frames set expires_at = now() - interval '1 day' where user_id = 'framer';
select set_config('request.jwt.claims', '{"sub":"framer"}', false);
set role authenticated;
select tests.fails($$select public.equip_frame('rose_gold')$$, '%frame_not_owned%', 'an expired frame cannot be worn');
select tests.fails($$select public.buy_frame('royal_crown', 'frame-key-0005')$$, '%insufficient_coins%', 'permanent frame needs enough coins');
reset role;
select tests.ok(tests.balance('framer') = 400, 'a failed purchase charges nothing');
-- SVIP levels (owner's thresholds) and SVIP-locked frames
select tests.ok(private.svip_level_for(19999) = 0, 'below 20,000 coins sent is no SVIP');
select tests.ok(private.svip_level_for(20000) = 1, '20,000 coins sent is SVIP 1');
select tests.ok(private.svip_level_for(59999) = 2, '59,999 coins sent is SVIP 2');
select tests.ok(private.svip_level_for(60000) = 3, '60,000 coins sent is SVIP 3');
select tests.ok(private.svip_level_for(140000) = 7, '140,000 coins sent is SVIP 7, the top');
select tests.ok(private.svip_level_for(1000000000) = 7, 'there is no level above SVIP 7');
update public.frame_catalog set active = true where id = 'pic_zynalive_gold';
select set_config('request.jwt.claims', '{"sub":"framer"}', false);
set role authenticated;
select tests.fails($$select public.buy_frame('pic_zynalive_gold', 'frame-key-0006')$$, '%svip_required%', 'an SVIP frame is locked before SVIP 1');
select tests.ok((public.my_svip() ->> 'level')::int = 0 and (public.my_svip() ->> 'next_at')::bigint = 20000, 'my_svip shows level 0 and the next threshold');
select tests.fails($$update public.frame_catalog set min_svip = 0 where id = 'pic_zynalive_gold'$$, '%permission denied%', 'clients cannot unlock SVIP frames');
reset role;
update public.frame_catalog set active = false where id = 'pic_zynalive_gold';
select tests.ok(tests.balance('framer') = 400, 'a locked frame charges nothing');
-- Phone sign-in check (Didit codes): service role only; staff refused like ID login
select set_config('request.jwt.claims', '{"sub":"framer"}', false);
set role authenticated;
select tests.fails($$select public.internal_user_sign_in_check('framer')$$, '%permission denied%', 'clients cannot call the phone sign-in check');
reset role;
select tests.ok((public.internal_user_sign_in_check('framer') ->> 'ok')::boolean, 'an ordinary active user may sign in by phone');
select tests.ok((public.internal_user_sign_in_check('no_such_user') ->> 'ok')::boolean, 'a brand-new number (no profile yet) may sign in');
select tests.ok((public.internal_user_sign_in_check('owner') ->> 'reason') = 'staff', 'staff cannot sign in by phone ticket');
-- VIP is bought with diamonds for 1 / 3 / 12 months (owner's prices); Wealth level decides which VIP; SVIP is reached by recharging OR sending
select tests.ok(private.vip_level_of('framer') = 0, 'no VIP before buying');
update public.platform_settings set value = jsonb_set(value, '{prices}', '{"1": [null, null, null, null, null, null, null], "3": [null, null, null, null, null, null, null], "12": [null, null, null, null, null, null, null]}') where key = 'vip_shop';
select set_config('request.jwt.claims', '{"sub":"framer"}', false);
set role authenticated;
select tests.fails($$select public.buy_vip(1, 1, 'vip-key-0001')$$, '%not_on_sale%', 'VIP cannot be bought before the owner sets a price');
select tests.fails($$insert into public.vip_purchases (user_id, level, coins, expires_at, idempotency_key) values ('framer', 7, 1, now() + interval '1 year', 'fake-vip')$$, '%permission denied%', 'no fake VIP purchases');
select tests.fails($$update public.platform_settings set value = '{}' where key = 'vip_shop'$$, '%permission denied%', 'clients cannot change VIP prices');
reset role;
update public.platform_settings set value = jsonb_set(jsonb_set(value, '{prices,1}', '[100, 100, null, null, null, null, null]'), '{prices,12}', '[100000, null, null, null, null, null, null]') where key = 'vip_shop';
select set_config('request.jwt.claims', '{"sub":"framer"}', false);
set role authenticated;
select tests.fails($$select public.buy_vip(1, 12, 'vip-key-0002')$$, '%insufficient_coins%', 'cannot buy VIP you cannot afford');
select tests.fails($$select public.buy_vip(1, 3, 'vip-key-0003')$$, '%not_on_sale%', 'a length with no price is not on sale');
select tests.fails($$select public.buy_vip(1, 2, 'vip-key-0006')$$, '%not_on_sale%', 'only the owner''s lengths can be bought');
select tests.fails($$select public.buy_vip(2, 1, 'vip-key-0007')$$, '%wealth_level_required%', 'Wealth level 1-9 can only buy VIP 1');
select public.buy_vip(1, 1, 'vip-key-0004');
select public.buy_vip(1, 1, 'vip-key-0004');
select tests.ok(tests.balance('framer') = 300, 'VIP charged once, at the owner''s price');
select tests.ok((public.my_vip() ->> 'level')::int = 1 and (public.my_vip() ->> 'max_buyable')::int = 1, 'bought VIP 1 shows as VIP 1; only VIP 1 is buyable at Wealth level 1');
select public.buy_vip(1, 1, 'vip-key-0005');
select tests.ok((select max(expires_at) from public.vip_purchases where user_id = 'framer') > now() + interval '59 days', 'buying the same level again adds the days');
reset role;
select tests.ok((select sum(amount) from public.platform_ledger where bucket = 'vip_sales'
  and ref_id in (select id::text from public.vip_purchases where user_id = 'framer')) = 200, 'VIP diamonds booked to the platform ledger');
update public.vip_purchases set expires_at = now() - interval '1 second' where user_id = 'framer';
select tests.ok(private.vip_level_of('framer') = 0, 'expired VIP is no VIP');
update public.platform_settings set value = jsonb_set(jsonb_set(value, '{prices,1}', '[null, null, null, null, null, null, null]'), '{prices,12}', '[null, null, null, null, null, null, null]') where key = 'vip_shop';
select tests.ok(private.svip_level_of('framer') = greatest(private.svip_level_for(private.coins_sent('framer')), private.svip_level_for(private.coins_recharged('framer'))), 'SVIP counts recharged or sent, whichever is further');

---------------------------------------------------------------------------------------
-- Gift tallies (hot-row fix): pending amounts are private and land exactly where it counts
---------------------------------------------------------------------------------------
insert into public.profiles (id, username) values ('tl_host', 'tl_host'), ('tl_rival', 'tl_rival'), ('tl_fan', 'tl_fan');
insert into public.hosts (user_id) values ('tl_host'), ('tl_rival');
insert into public.rooms (host_id, status, cover_url) values ('tl_host', 'live', 'x'), ('tl_rival', 'live', 'x');
insert into public.streams (room_id, host_id, title) select id, host_id, 'tally test' from public.rooms where host_id in ('tl_host', 'tl_rival');
update public.rooms r set current_stream_id = s.id from public.streams s where s.room_id = r.id and r.host_id in ('tl_host', 'tl_rival');
select private.lock_wallet('tl_fan');
select private.apply_coin_delta('tl_fan', 1000, 'adjustment', 'test', 'tl_fan', 'test-tl-fan-coins');
select set_config('request.jwt.claims', '{"sub":"tl_fan"}', false);
set role authenticated;
select tests.fails($$select * from private.gift_tallies$$, '%permission denied%', 'clients cannot read gift tallies');
select tests.fails($$insert into private.gift_tallies (kind, target, a) values ('earnings', 'tl_fan', 999999)$$, '%permission denied%', 'clients cannot add gift tallies');
select tests.fails($$select private.fold_tally('earnings', 'tl_host', true)$$, '%permission denied%', 'clients cannot fold tallies directly');
select public.send_gift((select id from public.rooms where host_id = 'tl_host'), 1, 10, 'tally-gift-0001');
reset role;
select tests.ok((select balance from public.creator_earnings where host_id = 'tl_host')
  = (select host_share from public.gifts where idempotency_key = 'tally-gift-0001'), 'an uncontended gift credits the host at once');
select tests.ok((select gift_coins from public.streams where host_id = 'tl_host') = (select coins_total from public.gifts where idempotency_key = 'tally-gift-0001'),
  'an uncontended gift updates the stream total at once');
select tests.ok(not exists (select 1 from private.gift_tallies where target = 'tl_host'), 'folded tallies are removed');

-- A tally another gift skipped (it was busy folding) is picked up by the host's own settle.
insert into private.gift_tallies (kind, target, a) values ('earnings', 'tl_host', 40);
select set_config('request.jwt.claims', '{"sub":"tl_host"}', false);
set role authenticated;
select public.settle_my_earnings();
reset role;
select tests.ok((select balance from public.creator_earnings where host_id = 'tl_host')
  = (select host_share from public.gifts where idempotency_key = 'tally-gift-0001') + 40, 'settle folds a host''s pending tallies exactly once');
select tests.ok((select lifetime from public.creator_earnings where host_id = 'tl_host')
  = (select balance from public.creator_earnings where host_id = 'tl_host'), 'lifetime earnings include folded tallies');

-- Ending a PK battle counts every pending tally before choosing the winner.
insert into public.pk_battles (room_a_id, room_b_id, status, score_a, score_b, started_at, ends_at)
  select a.id, b.id, 'live', 100, 0, now(), now() + interval '5 minutes'
  from public.rooms a, public.rooms b where a.host_id = 'tl_host' and b.host_id = 'tl_rival';
update public.rooms set current_battle_id = (select id from public.pk_battles where score_a = 100 and room_a_id = (select id from public.rooms where host_id = 'tl_host'))
  where host_id in ('tl_host', 'tl_rival');
insert into private.gift_tallies (kind, target, b) select 'pk', current_battle_id::text, 500 from public.rooms where host_id = 'tl_host';
select set_config('request.jwt.claims', '{"sub":"tl_host"}', false);
set role authenticated;
select public.end_pk_battle((select current_battle_id from public.rooms where host_id = 'tl_host'));
reset role;
select tests.ok((select score_b = 500 and winner_room_id = room_b_id from public.pk_battles
  where room_a_id = (select id from public.rooms where host_id = 'tl_host') and status = 'ended'), 'a pending PK tally counts and decides the winner');

-- Ending a stream counts its pending tallies in the final total.
insert into private.gift_tallies (kind, target, a, b) select 'stream', current_stream_id::text, 70, 7 from public.rooms where host_id = 'tl_host';
select set_config('request.jwt.claims', '{"sub":"tl_host"}', false);
set role authenticated;
select public.end_live();
reset role;
select tests.ok((select gift_coins from public.streams where host_id = 'tl_host')
  = (select coins_total from public.gifts where idempotency_key = 'tally-gift-0001') + 70, 'ending a stream folds its pending gift coins');
select tests.ok(not exists (select 1 from private.gift_tallies where kind in ('stream', 'pk')), 'ending a stream or battle leaves no tallies behind');
-- Leave no battle or live room behind for later test files.
delete from public.pk_battles where room_a_id = (select id from public.rooms where host_id = 'tl_host');
update public.rooms set status = 'offline', current_stream_id = null where host_id = 'tl_rival';

---------------------------------------------------------------------------------------
-- Rankings cache: private, shared for a short time, refreshed once it expires
---------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"tl_fan"}', false);
set role authenticated;
select tests.fails($$select * from private.rankings_cache$$, '%permission denied%', 'clients cannot read the rankings cache');
select tests.fails($$select private.compute_rankings('creator', 'week')$$, '%permission denied%', 'clients cannot call the uncached rankings');
select tests.fails($$select * from public.get_rankings('nonsense', 'week')$$, '%invalid_kind%', 'unknown ranking kind');
select count(*) from public.get_rankings('gifter', 'week');
reset role;
select tests.ok(exists (select 1 from private.rankings_cache where kind = 'gifter' and period = 'week'), 'a ranking is cached after the first call');
update private.rankings_cache set rows = '[{"rank":1,"subject_id":"cached_marker","label":"x","avatar_url":null,"score":1}]' where kind = 'gifter' and period = 'week';
select set_config('request.jwt.claims', '{"sub":"tl_fan"}', false);
set role authenticated;
select tests.ok((select subject_id from public.get_rankings('gifter', 'week') where rank = 1) = 'cached_marker', 'within 60 s the cached ranking is served');
reset role;
update private.rankings_cache set computed_at = now() - interval '2 minutes' where kind = 'gifter' and period = 'week';
select set_config('request.jwt.claims', '{"sub":"tl_fan"}', false);
set role authenticated;
select tests.ok((select subject_id from public.get_rankings('gifter', 'week') where rank = 1) <> 'cached_marker', 'an expired ranking is recomputed from the gifts');
reset role;

---------------------------------------------------------------------------------------
-- Viewer events: counts are the viewers in the live, the peak only goes up
---------------------------------------------------------------------------------------
insert into public.profiles (id, username) values ('ve_host', 've_host'), ('ve_fan', 've_fan');
insert into public.hosts (user_id) values ('ve_host');
insert into public.rooms (host_id, status, cover_url) values ('ve_host', 'live', 'x');
insert into public.streams (room_id, host_id, title) select id, host_id, 've' from public.rooms where host_id = 've_host';
update public.rooms r set current_stream_id = s.id from public.streams s where s.room_id = r.id and r.host_id = 've_host';
select public.internal_viewer_event((select livekit_room from public.rooms where host_id = 've_host'), 've_fan', true, 5);
select tests.ok((select viewer_count from public.rooms where host_id = 've_host') = 1
  and (select peak_viewers from public.streams where host_id = 've_host') = 1, 'a join sets the viewer count and peak');
select tests.ok(exists (select 1 from public.viewers v join public.streams s on s.id = v.stream_id where s.host_id = 've_host' and v.user_id = 've_fan' and v.left_at is null), 'a join records the viewer');
select public.internal_viewer_event((select livekit_room from public.rooms where host_id = 've_host'), 've_fan', false, 3);
select tests.ok((select viewer_count from public.rooms where host_id = 've_host') = 0
  and (select peak_viewers from public.streams where host_id = 've_host') = 1, 'a leave lowers the count but never the peak');
select tests.ok((select left_at is not null from public.viewers v join public.streams s on s.id = v.stream_id where s.host_id = 've_host' and v.user_id = 've_fan'), 'a leave records when the viewer left');
update public.rooms set status = 'offline' where host_id = 've_host';
select public.internal_viewer_event((select livekit_room from public.rooms where host_id = 've_host'), 've_fan', true, 40);
select tests.ok((select viewer_count from public.rooms where host_id = 've_host') = 0, 'events for a room that is not live are ignored');
-- The host's own connection leaving ends the live at once (owner, 19 Nov), unless it is a reconnect.
update public.rooms set status = 'live' where host_id = 've_host';
select public.internal_viewer_event((select livekit_room from public.rooms where host_id = 've_host'), 've_host', true, 1);
select public.internal_viewer_event((select livekit_room from public.rooms where host_id = 've_host'), 've_host', false, 0);
select tests.ok((select status from public.rooms where host_id = 've_host') = 'live', 'host leave right after a host join (reconnect) keeps the live');
update public.streams set host_last_joined_at = now() - interval '1 minute' where host_id = 've_host';
select public.internal_viewer_event((select livekit_room from public.rooms where host_id = 've_host'), 've_host', false, 0);
select tests.ok((select status from public.rooms where host_id = 've_host') <> 'live', 'host leaving the app ends the live at once');

---------------------------------------------------------------------------------------
-- Website APK: only the service role chooses which build zynalive.com/download offers
---------------------------------------------------------------------------------------
insert into public.platform_settings (key, value) values ('android_apk', '{"source": "https://expo.dev/artifacts/eas/test.apk"}') on conflict (key) do nothing;
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$update public.platform_settings set value = '{"source": "https://evil.example/x.apk"}' where key = 'android_apk'$$, '%permission denied%', 'client cannot change the website APK');
select tests.fails($$insert into public.platform_settings (key, value) values ('android_apk_2', '{}')$$, '%permission denied%', 'client cannot add settings');
reset role;

---------------------------------------------------------------------------------------
-- 2026-10-19 bug fixes
---------------------------------------------------------------------------------------
-- my_region(): signed-in only
select tests.ok(not has_function_privilege('anon', 'public.my_region()', 'execute'), 'signed-out visitors cannot call my_region');
select tests.ok(has_function_privilege('authenticated', 'public.my_region()', 'execute'), 'signed-in users can call my_region');

-- Profile photos only through set_avatar(), from the caller's own folder
insert into public.profiles (id, username) values ('av_user', 'av_user'), ('av_other', 'av_other');
update public.platform_settings set value = value || '{"avatars_base": "https://cdn.test/avatars"}' where key = 'media';
select set_config('request.jwt.claims', '{"sub":"av_user"}', false);
set role authenticated;
select tests.fails($$update public.profiles set avatar_url = 'https://evil.example/x.png' where id = 'av_user'$$, '%permission denied%', 'clients cannot write avatar_url directly');
select tests.fails($$select public.set_avatar('av_other/pic.png')$$, '%invalid_avatar%', 'a picture from someone else''s folder is refused');
select tests.fails($$select public.set_avatar('av_user/../x.png')$$, '%invalid_avatar%', 'path tricks are refused');
select tests.ok((select avatar_url from public.set_avatar('av_user/me.png')) = 'https://cdn.test/avatars/av_user/me.png', 'own picture is set from the configured base');
select tests.ok((select avatar_url from public.set_avatar(null)) is null, 'the photo can be removed');
reset role;

-- DMs to strangers: 3 until they reply or follow back
insert into public.profiles (id, username) values ('dm_a', 'dm_a'), ('dm_b', 'dm_b');
select set_config('request.jwt.claims', '{"sub":"dm_a"}', false);
set role authenticated;
select public.send_direct_message('dm_b', 'hi 1');
select public.send_direct_message('dm_b', 'hi 2');
select public.send_direct_message('dm_b', 'hi 3');
select tests.fails($$select public.send_direct_message('dm_b', 'hi 4')$$, '%wait_for_reply%', 'a 4th unanswered message to a stranger waits for a reply');
reset role;
select set_config('request.jwt.claims', '{"sub":"dm_b"}', false);
set role authenticated;
select public.send_direct_message('dm_a', 'hello back');
reset role;
select set_config('request.jwt.claims', '{"sub":"dm_a"}', false);
set role authenticated;
select tests.ok((select body from public.send_direct_message('dm_b', 'hi 4')) = 'hi 4', 'after a reply the conversation is open');
reset role;

-- Late room_finished for an earlier live does not end the current one
insert into public.profiles (id, username) values ('lf_host', 'lf_host');
insert into public.hosts (user_id) values ('lf_host');
insert into public.rooms (host_id, status, cover_url) values ('lf_host', 'live', 'x');
insert into public.streams (room_id, host_id, title, started_at, host_connected_at)
  select id, host_id, 'lf', now(), now() from public.rooms where host_id = 'lf_host';
update public.rooms r set current_stream_id = s.id from public.streams s where s.room_id = r.id and r.host_id = 'lf_host';
select public.internal_end_stream_by_livekit_room((select livekit_room from public.rooms where host_id = 'lf_host'), now() - interval '10 minutes');
select tests.ok((select status from public.rooms where host_id = 'lf_host') = 'live', 'room_finished for a LiveKit room created before this live is ignored');
select public.internal_end_stream_by_livekit_room((select livekit_room from public.rooms where host_id = 'lf_host'), now());
select tests.ok((select status from public.rooms where host_id = 'lf_host') = 'offline', 'room_finished for the current LiveKit room ends the live');

-- A live whose host never connected is ended by the next join anywhere; connected lives stay
insert into public.profiles (id, username) values ('uc_host', 'uc_host'), ('ok_host', 'ok_host'), ('uc_fan', 'uc_fan');
insert into public.hosts (user_id) values ('uc_host'), ('ok_host');
insert into public.rooms (host_id, status, cover_url) values ('uc_host', 'live', 'x'), ('ok_host', 'live', 'x');
insert into public.streams (room_id, host_id, title, started_at, host_connected_at)
  select id, host_id, 'uc', now() - interval '20 minutes', case when host_id = 'ok_host' then now() - interval '20 minutes' end
  from public.rooms where host_id in ('uc_host', 'ok_host');
update public.rooms r set current_stream_id = s.id from public.streams s where s.room_id = r.id and r.host_id in ('uc_host', 'ok_host');
select public.internal_viewer_event((select livekit_room from public.rooms where host_id = 'ok_host'), 'uc_fan', true, 1);
select tests.ok((select status from public.rooms where host_id = 'uc_host') = 'offline', 'a live whose host never connected for 10 minutes is ended');
select tests.ok((select status from public.rooms where host_id = 'ok_host') = 'live', 'a connected live is not touched');

-- A guest who left inside the seat grace and stayed away loses the seat on the next event
insert into public.profiles (id, username) values ('st_guest', 'st_guest'), ('st_fan', 'st_fan');
insert into public.viewers (stream_id, user_id, left_at)
  select current_stream_id, 'st_guest', now() - interval '30 seconds' from public.rooms where host_id = 'ok_host';
insert into public.room_seats (room_id, seat, user_id, created_at)
  select id, 1, 'st_guest', now() - interval '40 seconds' from public.rooms where host_id = 'ok_host';
select public.internal_viewer_event((select livekit_room from public.rooms where host_id = 'ok_host'), 'st_fan', true, 2);
select tests.ok(not exists (select 1 from public.room_seats where user_id = 'st_guest'), 'a seat left behind during the grace is freed');

---------------------------------------------------------------------------------------
-- 2026-10-19 app analysis fixes
---------------------------------------------------------------------------------------
-- Every table clients can reach has Row Level Security (catches a future table without it).
select tests.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
), 'every public table has row level security');

-- Fallback rate limit: counts per key inside the window; only the service role may call it.
select tests.ok(not has_function_privilege('authenticated', 'public.internal_rate_limit(text, int, int)', 'execute'), 'clients cannot call the rate limiter');
select tests.ok(public.internal_rate_limit('t:rl', 2, 60) and public.internal_rate_limit('t:rl', 2, 60), 'requests within the limit pass');
select tests.ok(not public.internal_rate_limit('t:rl', 2, 60), 'the request over the limit is refused');
select tests.ok(public.internal_rate_limit('t:other', 2, 60), 'other users and actions have their own count');
update private.rate_limits set window_start = now() - interval '2 minutes' where key = 't:rl';
select tests.ok(public.internal_rate_limit('t:rl', 2, 60), 'a new window starts the count again');

-- A new live sweeps lives whose host never connected (no join needed).
insert into public.profiles (id, username) values ('sw_old', 'sw_old'), ('sw_new', 'sw_new');
insert into public.hosts (user_id) values ('sw_old'), ('sw_new');
insert into public.rooms (host_id, status, cover_url) values ('sw_old', 'live', 'x');
insert into public.streams (room_id, host_id, title, started_at)
  select id, host_id, 'sw', now() - interval '20 minutes' from public.rooms where host_id = 'sw_old';
update public.rooms r set current_stream_id = s.id from public.streams s where s.room_id = r.id and r.host_id = 'sw_old';
insert into public.rooms (host_id, status, cover_url) values ('sw_new', 'live', 'x');
insert into public.streams (room_id, host_id, title) select id, host_id, 'sw' from public.rooms where host_id = 'sw_new';
select tests.ok((select status from public.rooms where host_id = 'sw_old') = 'offline', 'a new live ends a dead one whose host never connected');

-- Viewer count comes from who is in the live, not LiveKit's estimate (host reconnecting).
insert into public.profiles (id, username) values ('vc_fan1', 'vc_fan1'), ('vc_fan2', 'vc_fan2');
select public.internal_viewer_event((select livekit_room from public.rooms where host_id = 'ok_host'), 'vc_fan1', true, 0);
select public.internal_viewer_event((select livekit_room from public.rooms where host_id = 'ok_host'), 'vc_fan2', true, 0);
select public.internal_viewer_event((select livekit_room from public.rooms where host_id = 'ok_host'), 'vc_fan1', false, 99);
select tests.ok((select viewer_count from public.rooms where host_id = 'ok_host')
  = (select count(*) from public.viewers v join public.rooms r on r.current_stream_id = v.stream_id where r.host_id = 'ok_host' and v.left_at is null), 'viewer count matches the viewers in the live');

---------------------------------------------------------------------------------------
-- 2026-10-19 security audit fixes
---------------------------------------------------------------------------------------
-- No internal_* function is callable by clients (blanket check against regressions).
select tests.ok(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'internal\_%'
    and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
), 'clients cannot execute any internal_* function');

-- A Supabase Auth token (always a real uuid sub) maps to no user unless some profile's
-- auth_user_id matches it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","iss":"https://ref.supabase.co/auth/v1"}', false);
select tests.ok(public.requesting_user_id() is null, 'a Supabase Auth token maps to no user');
select set_config('request.jwt.claims', '{"sub":"alice","iss":"https://clerk.zynalive.com"}', false);
select tests.ok(public.requesting_user_id() = 'alice', 'a Clerk token maps to its user');

-- A banned owner loses admin rights. OWNER_ADMIN is never moderatable by anyone, even the owner;
-- a SUPER_ADMIN target can only be moderated by the owner (17 Dec 2026, owner console RBAC fix).
insert into public.profiles (id, username, role) values ('sec_owner', 'sec_owner', 'OWNER_ADMIN'), ('sec_root', 'sec_root', 'SUPER_ADMIN'), ('sec_root2', 'sec_root2', 'SUPER_ADMIN'), ('sec_user', 'sec_user', 'USER');
select set_config('request.jwt.claims', '{"sub":"sec_owner"}', false);
set role authenticated;
select tests.ok(public.is_platform_admin(), 'an active owner is an admin');
select tests.fails($$select public.apply_moderation_action('sec_owner', 'temp_ban', 'x', 24)$$, '%protected_account%', 'nobody, not even the owner, can moderate OWNER_ADMIN');
select public.apply_moderation_action('sec_root', 'temp_ban', 'x', 24);
select tests.ok((select status from public.profiles where id = 'sec_root') = 'banned', 'the owner can moderate a super admin');
reset role;
update public.profiles set status = 'active', status_until = null where id = 'sec_root';
select set_config('request.jwt.claims', '{"sub":"sec_root2"}', false);
set role authenticated;
select tests.fails($$select public.apply_moderation_action('sec_root', 'temp_ban', 'x', 24)$$, '%protected_account%', 'a super admin cannot moderate another super admin');
select tests.fails($$select public.apply_moderation_action('sec_owner', 'temp_ban', 'x', 24)$$, '%protected_account%', 'a super admin cannot moderate the owner');
reset role;
update public.profiles set status = 'banned' where id = 'sec_owner';
select set_config('request.jwt.claims', '{"sub":"sec_owner"}', false);
set role authenticated;
select tests.ok(not public.is_platform_admin(), 'a banned owner is not an admin');
select tests.fails($$select public.apply_moderation_action('sec_user', 'warning', 'x')$$, '%forbidden%', 'a banned owner cannot moderate');
reset role;
update public.profiles set status = 'active', status_until = null where id = 'sec_owner';

-- is_owner(): true only for an active OWNER_ADMIN, distinct from is_platform_admin() (also true for SUPER_ADMIN).
select set_config('request.jwt.claims', '{"sub":"sec_owner"}', false);
set role authenticated;
select tests.ok(public.is_owner(), 'OWNER_ADMIN is the owner');
select tests.ok(exists(select 1 from public.list_staff_accounts()), 'owner can list staff accounts');
reset role;
select set_config('request.jwt.claims', '{"sub":"sec_root2"}', false);
set role authenticated;
select tests.ok(not public.is_owner(), 'SUPER_ADMIN is not the owner');
select tests.ok(public.is_platform_admin(), 'SUPER_ADMIN is still a platform admin');
reset role;
select set_config('request.jwt.claims', '{"sub":"sec_user"}', false);
set role authenticated;
select tests.fails($$select public.list_staff_accounts()$$, '%forbidden%', 'a plain user cannot list staff accounts');
reset role;

-- internal_owner_create_staff_id(): owner console "Create staff ID" (17 Dec 2026). Service-role
-- only (the Edge Function creates the Supabase Auth user first); never OWNER_ADMIN, owner-only.
select set_config('request.jwt.claims', '{"sub":"sec_owner"}', false);
set role authenticated;
select tests.fails($$select public.internal_owner_create_staff_id('sec_owner', gen_random_uuid(), 'New Staff', 'AGENCY_ADMIN')$$,
  '%permission denied%', 'create staff id: clients cannot call it directly (Edge Function only)');
reset role;
select tests.fails($$select public.internal_owner_create_staff_id('sec_root2', gen_random_uuid(), 'New Staff', 'AGENCY_ADMIN')$$,
  '%forbidden%', 'create staff id: a super admin cannot create one');
select tests.fails($$select public.internal_owner_create_staff_id('sec_user', gen_random_uuid(), 'New Staff', 'AGENCY_ADMIN')$$,
  '%forbidden%', 'create staff id: a plain user cannot create one');
select tests.fails($$select public.internal_owner_create_staff_id('sec_owner', gen_random_uuid(), 'New Staff', 'OWNER_ADMIN')$$,
  '%invalid_role%', 'create staff id: never grants OWNER_ADMIN');
select tests.fails($$select public.internal_owner_create_staff_id('sec_owner', gen_random_uuid(), 'New Staff', 'USER')$$,
  '%invalid_role%', 'create staff id: never grants a plain USER role');
select tests.fails($$select public.internal_owner_create_staff_id('sec_owner', gen_random_uuid(), '  ', 'AGENCY_ADMIN')$$,
  '%name_required%', 'create staff id: a blank name is refused');
select tests.ok((public.internal_owner_create_staff_id('sec_owner', gen_random_uuid(), 'New Staff', 'SUPER_ADMIN')).role = 'SUPER_ADMIN',
  'create staff id: the owner creates one at the role they pick');
select tests.ok(exists(select 1 from public.audit_logs where action = 'staff_id_created' and actor_id = 'sec_owner'), 'create staff id: audited');

-- Uploads need the host ID check.
insert into public.profiles (id, username) values ('sec_host', 'sec_host');
insert into public.hosts (user_id) values ('sec_host');
update public.platform_settings set value = value || '{"uploads_enabled": true}' where key = 'media';
select set_config('request.jwt.claims', '{"sub":"sec_host"}', false);
set role authenticated;
select tests.fails($$select public.create_media_upload('Clip', 'mp4')$$, '%verification_required%', 'an unverified host cannot publish videos');
reset role;

-- Support tickets: 5 a day.
select set_config('request.jwt.claims', '{"sub":"sec_user"}', false);
set role authenticated;
select public.create_support_ticket('Help me', 'Something broke') from generate_series(1, 5);
select tests.fails($$select public.create_support_ticket('Help me', 'Something broke')$$, '%slow_down%', 'a 6th support ticket in a day is refused');
reset role;

-- Agency staff no longer read reports or withdrawals through RLS.
select tests.ok(not exists (select 1 from pg_policies where tablename in ('reports', 'withdrawals') and qual like '%is_agency_admin_of_user%'),
  'reports and withdrawals are not visible to agency staff');

-- Hidden chat can't be read through a translation.
insert into public.rooms (host_id, status, cover_url) values ('sec_host', 'offline', 'x');
insert into public.messages (room_id, sender_id, body) select id, 'sec_host', 'hello' from public.rooms where host_id = 'sec_host';
insert into public.message_translations (message_id, language, body) select id, 'ur', 'salaam' from public.messages where sender_id = 'sec_host';
select set_config('request.jwt.claims', '{"sub":"sec_user"}', false);
set role authenticated;
select tests.ok((select count(*) from public.message_translations t join public.messages m on m.id = t.message_id where m.sender_id = 'sec_host') = 1, 'a visible message''s translation is readable');
reset role;
update public.messages set status = 'hidden' where sender_id = 'sec_host';
set role authenticated;
select tests.ok((select count(*) from public.message_translations where body = 'salaam') = 0, 'a hidden message''s translation is not readable');
reset role;

-- AI coaching is private to the host.
insert into public.streams (room_id, host_id, title) select id, host_id, 'c' from public.rooms where host_id = 'sec_host';
insert into public.stream_coaching (stream_id, host_id, summary) select id, host_id, '{"headline":"x"}' from public.streams where host_id = 'sec_host';
select set_config('request.jwt.claims', '{"sub":"sec_user"}', false);
set role authenticated;
select tests.ok((select count(*) from public.stream_coaching) = 0, 'others cannot read a host''s coaching');
reset role;
select set_config('request.jwt.claims', '{"sub":"sec_host"}', false);
set role authenticated;
select tests.ok((select count(*) from public.stream_coaching) = 1, 'the host reads their own coaching');
reset role;

-- 2026-10-26 IP blocks
-- Requests from a blocked address or range are refused; others pass; only admins edit the list.
insert into private.blocked_ips (ip, reason) values ('162.128.44.156', 'test'), ('10.9.0.0/16', 'test range');
select tests.ok(has_function_privilege('anon', 'public.check_request_ip()', 'execute'), 'the IP check runs for signed-out requests too');
select set_config('request.headers', '{"cf-connecting-ip":"162.128.44.156"}', false);
set role authenticated;
select tests.fails($$select public.check_request_ip()$$, '%blocked%', 'a blocked IP is refused');
select set_config('request.headers', '{"x-forwarded-for":"10.9.4.2, 172.16.0.1"}', false);
select tests.fails($$select public.check_request_ip()$$, '%blocked%', 'an IP inside a blocked range is refused');
select set_config('request.headers', '{"cf-connecting-ip":"162.128.44.157"}', false);
select public.check_request_ip();
select set_config('request.headers', '{"cf-connecting-ip":"not-an-ip"}', false);
select public.check_request_ip();
select set_config('request.headers', '', false);
select public.check_request_ip();
select tests.fails($$select count(*) from private.blocked_ips$$, '%permission denied%', 'clients cannot read the block list');
reset role;
insert into public.profiles (id, username, role) values ('ipb_owner', 'ipb_owner', 'OWNER_ADMIN'), ('ipb_user', 'ipb_user', 'USER');
select set_config('request.jwt.claims', '{"sub":"ipb_user"}', false);
set role authenticated;
select tests.fails($$select public.block_ip('1.2.3.4')$$, '%forbidden%', 'a normal user cannot block IPs');
reset role;
select set_config('request.jwt.claims', '{"sub":"ipb_owner"}', false);
set role authenticated;
select public.block_ip('1.2.3.4', 'spam', 'ipb_user');
select tests.fails($$select public.block_ip('nope')$$, '%invalid_ip%', 'a bad IP is rejected');
reset role;
select tests.ok(exists (select 1 from private.blocked_ips where ip = '1.2.3.4' and created_by = 'ipb_owner'), 'an admin blocks an IP');
select set_config('request.jwt.claims', '{"sub":"ipb_owner"}', false);
set role authenticated;
select public.unblock_ip('1.2.3.4');
reset role;
select tests.ok(not exists (select 1 from private.blocked_ips where ip = '1.2.3.4'), 'an admin unblocks an IP');
select set_config('request.headers', '', false);

-- 2026-10-27 Privacy & notification settings
insert into public.profiles (id, username) values ('pv_a', 'pv_a'), ('pv_b', 'pv_b'), ('pv_c', 'pv_c');
insert into public.follows (follower_id, followee_id) values ('pv_b', 'pv_c');  -- pv_b follows pv_c
-- "No one": nobody can start or continue a conversation.
update public.profiles set who_can_message = 'nobody' where id = 'pv_b';
select set_config('request.jwt.claims', '{"sub":"pv_a"}', false);
set role authenticated;
select tests.fails($$select public.send_direct_message('pv_b', 'hi')$$, '%messages_off%', 'no one can message someone who chose "No one"');
reset role;
-- "People you follow": only people the recipient follows.
update public.profiles set who_can_message = 'followers' where id = 'pv_b';
select set_config('request.jwt.claims', '{"sub":"pv_a"}', false);
set role authenticated;
select tests.fails($$select public.send_direct_message('pv_b', 'hi')$$, '%messages_followers_only%', 'a stranger cannot message a "People you follow" account');
reset role;
select set_config('request.jwt.claims', '{"sub":"pv_c"}', false);
set role authenticated;
select tests.ok((select body from public.send_direct_message('pv_b', 'hello')) = 'hello', 'someone they follow can message them');
-- People change only their own privacy settings.
update public.profiles set who_can_message = 'nobody', hide_from_nearby = true where id = 'pv_c';
update public.profiles set who_can_message = 'nobody' where id = 'pv_a';
reset role;
select tests.ok((select who_can_message = 'nobody' and hide_from_nearby from public.profiles where id = 'pv_c'), 'a person sets their own privacy');
select tests.ok((select who_can_message = 'everyone' from public.profiles where id = 'pv_a'), 'nobody can change someone else''s privacy');
-- Muted notification groups are skipped; account notices can't be muted.
select set_config('request.jwt.claims', '{"sub":"pv_a"}', false);
set role authenticated;
select public.set_notification_muted('pk_battles', true);
select tests.fails($$select public.set_notification_muted('withdrawal', true)$$, '%not_mutable%', 'account and payment notices cannot be muted');
select tests.fails($$insert into public.notification_settings (user_id, muted) values ('pv_a', '{}')$$, '%permission denied%', 'settings change only through the function');
reset role;
select private.notify('pv_a', 'pk_battle_invite', 'PK', 'x');
select private.notify('pv_a', 'withdrawal', 'Paid', 'x');
select tests.ok((select count(*) from public.notifications where user_id = 'pv_a' and type = 'pk_battle_invite') = 0, 'a muted group is not delivered');
select tests.ok((select count(*) from public.notifications where user_id = 'pv_a' and type = 'withdrawal') = 1, 'account notices still arrive');
select set_config('request.jwt.claims', '{"sub":"pv_a"}', false);
set role authenticated;
select public.set_notification_muted('pk_battles', false);
reset role;
select private.notify('pv_a', 'pk_battle_invite', 'PK', 'x');
select tests.ok((select count(*) from public.notifications where user_id = 'pv_a' and type = 'pk_battle_invite') = 1, 'unmuting brings it back');
select set_config('request.headers', '', false);

-- PK invites "only from people I follow"; display privacy switches are the owner's own to change.
insert into public.profiles (id, username) values ('pv_h1', 'pv_h1'), ('pv_h2', 'pv_h2');
insert into public.hosts (user_id) values ('pv_h1'), ('pv_h2');
insert into public.rooms (host_id, status, cover_url) values ('pv_h1', 'live', 'x'), ('pv_h2', 'live', 'x');
update public.profiles set pk_invites_followers_only = true where id = 'pv_h2';
select set_config('request.jwt.claims', '{"sub":"pv_h1"}', false);
set role authenticated;
select tests.fails($$select public.invite_pk_battle((select id from public.rooms where host_id = 'pv_h2'))$$, '%pk_invites_followers_only%', 'a stranger cannot send a PK invite to a followers-only host');
reset role;
insert into public.follows (follower_id, followee_id) values ('pv_h2', 'pv_h1');
select set_config('request.jwt.claims', '{"sub":"pv_h1"}', false);
set role authenticated;
select tests.ok((select status from public.invite_pk_battle((select id from public.rooms where host_id = 'pv_h2'))) = 'invited', 'a host they follow can invite them');
update public.profiles set hide_location = true, message_requests = false where id = 'pv_h1';
reset role;
select tests.ok((select hide_location and not message_requests from public.profiles where id = 'pv_h1'), 'a person sets their own display privacy');
-- Leave no battle behind (later test files expect a clean pk_battles table).
update public.rooms set current_battle_id = null where host_id in ('pv_h1', 'pv_h2');
delete from public.pk_battles where room_a_id in (select id from public.rooms where host_id in ('pv_h1', 'pv_h2'));
select set_config('request.headers', '', false);

-- Birthday: set once; under-18s are restricted everywhere and can't buy diamonds.
insert into public.profiles (id, username) values ('ag_adult', 'ag_adult'), ('ag_minor', 'ag_minor');
select set_config('request.jwt.claims', '{"sub":"ag_adult"}', false);
set role authenticated;
select tests.fails($$select public.set_birth_date((current_date + 1))$$, '%invalid_birth_date%', 'a future birth date is refused');
select tests.ok(public.set_birth_date(date '1990-05-01') = 'adult', 'an adult is marked adult');
select tests.fails($$select public.set_birth_date(date '1980-01-01')$$, '%birth_date_already_set%', 'the birth date can be given only once');
select tests.fails($$update public.profiles set age_check = 'adult' where id = 'ag_adult'$$, '%permission denied%', 'nobody can set their own age result');
select tests.fails($$select * from private.birthdates$$, '%permission denied%', 'birth dates are private');
reset role;
select set_config('request.jwt.claims', '{"sub":"ag_minor"}', false);
set role authenticated;
select tests.ok(public.set_birth_date((current_date - interval '15 years')::date) = 'minor', 'a 15-year-old is marked minor');
select tests.fails($$select public.send_direct_message('ag_adult', 'hi')$$, '%account_restricted%', 'a minor cannot use messages');
reset role;
select tests.ok(public.user_status('ag_minor') = 'restricted' and public.user_status('ag_adult') = 'active', 'only the minor is restricted');
select tests.fails($$select public.internal_create_payment('ag_minor', (select id from public.coin_packages where active and region = private.user_region('ag_minor') limit 1))$$, '%under_18%', 'a minor cannot buy diamonds');

-- Interests: own profile only, known topics only.
select set_config('request.jwt.claims', '{"sub":"ag_adult"}', false);
set role authenticated;
update public.profiles set interests = '{music,gaming}' where id = 'ag_adult';
select tests.fails($$update public.profiles set interests = '{hacking}' where id = 'ag_adult'$$, '%check%', 'unknown interests are refused');
update public.profiles set interests = '{chat}' where id = 'ag_minor';
reset role;
select tests.ok((select interests = '{music,gaming}' from public.profiles where id = 'ag_adult'), 'a person sets their own interests');
select tests.ok((select interests = '{}' from public.profiles where id = 'ag_minor'), 'nobody sets someone else''s interests');

-- Fan club: join only yourself, only a host you follow; leave only yourself.
insert into public.profiles (id, username) values ('fc_host', 'fc_host'), ('fc_fan', 'fc_fan'), ('fc_other', 'fc_other');
insert into public.hosts (user_id) values ('fc_host');
select set_config('request.jwt.claims', '{"sub":"fc_fan"}', false);
set role authenticated;
select tests.fails($$insert into public.fan_club_members (host_id, user_id) values ('fc_host', 'fc_fan')$$, '%row-level security%', 'you must follow a host to join their fan club');
insert into public.follows (follower_id, followee_id) values ('fc_fan', 'fc_host');
insert into public.fan_club_members (host_id, user_id) values ('fc_host', 'fc_fan');
select tests.fails($$insert into public.fan_club_members (host_id, user_id) values ('fc_host', 'fc_other')$$, '%row-level security%', 'nobody can add someone else to a fan club');
select tests.fails($$insert into public.fan_club_members (host_id, user_id) values ('fc_other', 'fc_fan')$$, '%row-level security%', 'only hosts have fan clubs');
reset role;
insert into public.follows (follower_id, followee_id) values ('fc_other', 'fc_host');
insert into public.fan_club_members (host_id, user_id) values ('fc_host', 'fc_other');
select set_config('request.jwt.claims', '{"sub":"fc_fan"}', false);
set role authenticated;
delete from public.fan_club_members where user_id = 'fc_other';
reset role;
select tests.ok((select count(*) from public.fan_club_members where host_id = 'fc_host') = 2, 'nobody can remove someone else from a fan club');

-- Chat list options are private to their owner.
select set_config('request.jwt.claims', '{"sub":"fc_fan"}', false);
set role authenticated;
insert into public.dm_thread_prefs (user_id, other_id, pinned) values ('fc_fan', 'fc_host', true);
select tests.fails($$insert into public.dm_thread_prefs (user_id, other_id, muted) values ('fc_other', 'fc_host', true)$$, '%row-level security%', 'nobody can change someone else''s chat options');
reset role;
insert into public.dm_thread_prefs (user_id, other_id, muted) values ('fc_other', 'fc_fan', true);
select set_config('request.jwt.claims', '{"sub":"fc_fan"}', false);
set role authenticated;
select tests.ok((select count(*) from public.dm_thread_prefs) = 1, 'people see only their own chat options');
reset role;
select set_config('request.jwt.claims', '', false);

-- Live pause (no-face rule): only the host pauses their own live; it ends with the live.
insert into public.profiles (id, username) values ('lp_host', 'lp_host'), ('lp_viewer', 'lp_viewer');
insert into public.hosts (user_id) values ('lp_host');
insert into public.rooms (host_id, status, cover_url) values ('lp_host', 'live', 'x');
select set_config('request.jwt.claims', '{"sub":"lp_viewer"}', false);
set role authenticated;
select tests.fails($$select public.set_live_paused(true, 'no_face')$$, '%not_a_host%', 'a viewer cannot pause a live');
select tests.fails($$update public.rooms set host_paused = true where host_id = 'lp_host'$$, '%permission denied%', 'nobody writes the pause flag directly');
reset role;
select set_config('request.jwt.claims', '{"sub":"lp_host"}', false);
set role authenticated;
select public.set_live_paused(true, 'no_face');
reset role;
select tests.ok((select host_paused from public.rooms where host_id = 'lp_host'), 'the host pauses their own live');
update public.rooms set status = 'offline' where host_id = 'lp_host';
select tests.ok((select not host_paused from public.rooms where host_id = 'lp_host'), 'ending the live clears the pause');
select set_config('request.jwt.claims', '', false);
-- Paused time is not live time (owner, 19 Nov): resuming adds the pause to streams.paused_seconds, and
-- ending the live leaves paused time out of the host's total.
update public.rooms set status = 'live' where host_id = 'lp_host';
insert into public.streams (room_id, host_id, title, started_at) select id, host_id, 'lp', now() - interval '10 minutes' from public.rooms where host_id = 'lp_host';
update public.rooms r set current_stream_id = s.id from public.streams s where s.room_id = r.id and r.host_id = 'lp_host';
select set_config('request.jwt.claims', '{"sub":"lp_host"}', false);
set role authenticated;
select public.set_live_paused(true, 'no_face');
reset role;
update public.rooms set host_paused_at = now() - interval '3 minutes' where host_id = 'lp_host';
select set_config('request.jwt.claims', '{"sub":"lp_host"}', false);
set role authenticated;
select public.set_live_paused(false);
select public.set_live_paused(true, 'host');
reset role;
update public.rooms set host_paused_at = now() - interval '2 minutes' where host_id = 'lp_host';
select tests.ok((select paused_seconds between 179 and 181 from public.streams where host_id = 'lp_host'), 'resuming adds the paused time');
select private.end_stream((select id from public.rooms where host_id = 'lp_host'));
select tests.ok((select paused_seconds between 299 and 301 from public.streams where host_id = 'lp_host'), 'a pause still running when the live ends counts as paused');
select tests.ok((select total_live_seconds between 299 and 302 from public.hosts where user_id = 'lp_host'), 'the host gets only the unpaused time (10 min - 5 min paused)');
select set_config('request.jwt.claims', '', false);

-- Host tools: sticker, comment settings, newcomers, paid promotion.
insert into public.profiles (id, username) values ('ht_host', 'ht_host'), ('ht_fan', 'ht_fan'), ('ht_new', 'ht_new'), ('ht_old', 'ht_old');
insert into public.hosts (user_id) values ('ht_host');
insert into public.rooms (host_id, status, cover_url) values ('ht_host', 'live', 'x');
insert into public.streams (room_id, host_id, title, ended_at) select id, 'ht_host', 'old live', now() - interval '1 day' from public.rooms where host_id = 'ht_host';
insert into public.streams (room_id, host_id, title) select id, 'ht_host', 'now' from public.rooms where host_id = 'ht_host';
update public.rooms set current_stream_id = (select id from public.streams where host_id = 'ht_host' and ended_at is null) where host_id = 'ht_host';
insert into public.viewers (stream_id, user_id) select id, 'ht_old' from public.streams where host_id = 'ht_host';
insert into public.viewers (stream_id, user_id) select id, 'ht_new' from public.streams where host_id = 'ht_host' and ended_at is null;
select set_config('request.jwt.claims', '{"sub":"ht_fan"}', false);
set role authenticated;
select tests.fails($$select public.set_live_sticker('🔥')$$, '%not_live%', 'a viewer cannot put a sticker on someone''s live');
select tests.fails($$select public.set_chat_settings('off', 0)$$, '%not_a_host%', 'a viewer cannot change comment settings');
select tests.fails($$update public.rooms set promoted_until = now() + interval '1 day' where host_id = 'ht_host'$$, '%permission denied%', 'nobody promotes a live by writing the room');
select tests.ok((select count(*) from public.live_newcomers()) = 0, 'newcomers are only for the host');
reset role;
select set_config('request.jwt.claims', '{"sub":"ht_host"}', false);
set role authenticated;
select public.set_live_sticker('🔥');
select tests.fails($$select public.set_live_sticker('💣')$$, '%invalid_sticker%', 'only listed stickers');
select tests.ok((select array_agg(user_id) from public.live_newcomers()) = array['ht_new'], 'newcomers are first-time viewers only');
select public.set_chat_settings('followers', 10);
select tests.fails($$select public.promote_live(30, 'promo-key-1')$$, '%insufficient_coins%', 'promotion needs enough diamonds');
reset role;
select tests.ok((select sticker = '🔥' from public.rooms where host_id = 'ht_host'), 'the host sets a sticker');
-- comment settings are enforced for viewers, not the host
select set_config('request.jwt.claims', '{"sub":"ht_fan"}', false);
set role authenticated;
select tests.fails($$select public.send_chat_message((select id from public.rooms where host_id = 'ht_host'), 'hi')$$, '%chat_followers_only%', 'followers-only chat refuses non-followers');
reset role;
insert into public.follows (follower_id, followee_id) values ('ht_fan', 'ht_host');
select set_config('request.jwt.claims', '{"sub":"ht_fan"}', false);
set role authenticated;
select public.send_chat_message((select id from public.rooms where host_id = 'ht_host'), 'hi');
select tests.fails($$select public.send_chat_message((select id from public.rooms where host_id = 'ht_host'), 'again')$$, '%chat_slow_mode%', 'slow mode holds a second message');
reset role;
select set_config('request.jwt.claims', '{"sub":"ht_host"}', false);
set role authenticated;
select public.send_chat_message((select id from public.rooms where host_id = 'ht_host'), 'host can always talk');
reset role;
-- paid promotion: charged once per key, extends the promotion, ledger entry written
select private.lock_wallet('ht_host');
update public.wallets set coin_balance = 1000 where user_id = 'ht_host';
select set_config('request.jwt.claims', '{"sub":"ht_host"}', false);
set role authenticated;
select public.promote_live(30, 'promo-key-2');
select public.promote_live(30, 'promo-key-2');
select tests.fails($$select public.promote_live(15, 'promo-key-3')$$, '%invalid_minutes%', 'only 10, 30 or 60 minutes');
reset role;
select tests.ok((select coin_balance = 700 from public.wallets where user_id = 'ht_host'), 'a promotion is charged once per key');
select tests.ok((select promoted_until > now() + interval '29 minutes' from public.rooms where host_id = 'ht_host'), 'the live is promoted');
select tests.ok((select count(*) = 1 from public.platform_ledger where bucket = 'promotion_sales'), 'promotion revenue is recorded');
update public.rooms set status = 'offline' where host_id = 'ht_host';
select tests.ok((select sticker is null and promoted_until is null from public.rooms where host_id = 'ht_host'), 'ending the live clears sticker and promotion');
select set_config('request.jwt.claims', '', false);

-- In-app purchases (Google Play / App Store): only the server, with the store's answer, credits.
insert into public.profiles (id, username, country) values ('iap_buyer', 'iap_buyer', 'PK'), ('iap_other', 'iap_other', 'PK'), ('iap_minor', 'iap_minor', 'PK');
update public.profiles set age_check = 'minor' where id = 'iap_minor';
select set_config('request.jwt.claims', '{"sub":"iap_buyer"}', false);
set role authenticated;
select tests.fails($$select public.internal_credit_store_purchase('iap_buyer', 'google_play', 'zynalive_diamonds_350', 'tok-1', 'GPA.1')$$, '%permission denied%', 'a client cannot credit a store purchase');
reset role;
select set_config('request.jwt.claims', '', false);
set role service_role;
select tests.ok((public.internal_credit_store_purchase('iap_buyer', 'google_play', 'zynalive_diamonds_350', 'tok-1', 'GPA.1') ->> 'credited')::boolean, 'a verified Play purchase credits');
select tests.ok(not (public.internal_credit_store_purchase('iap_buyer', 'google_play', 'zynalive_diamonds_350', 'tok-1', 'GPA.1') ->> 'credited')::boolean, 'the same purchase never credits twice');
select tests.fails($$select public.internal_credit_store_purchase('iap_other', 'google_play', 'zynalive_diamonds_350', 'tok-1', 'GPA.1')$$, '%purchase_not_yours%', 'another account cannot claim someone''s purchase');
select tests.fails($$select public.internal_credit_store_purchase('iap_buyer', 'google_play', 'not_a_product', 'tok-2', 'GPA.2')$$, '%invalid_package%', 'unknown store products are refused');
select tests.fails($$select public.internal_credit_store_purchase('iap_minor', 'app_store', 'zynalive_diamonds_140', '2000001', '2000001')$$, '%under_18%', 'minors are refused');
select tests.ok((public.internal_credit_store_purchase('iap_buyer', 'app_store', 'zynalive_diamonds_140', '2000002', '2000002') ->> 'credited')::boolean, 'a verified App Store purchase credits');
reset role;
select tests.ok(tests.balance('iap_buyer') = 490, 'store purchases add exactly the package diamonds');
select tests.ok((select count(*) = 2 from public.platform_ledger l join public.payments p on l.ref_id = p.id::text
  where l.bucket = 'store_fee' and p.user_id = 'iap_buyer'), 'the store fee is recorded');
set role service_role;
select tests.ok((public.internal_refund_payment('gp:GPA.1') ->> 'reversed')::boolean, 'a store refund reverses the purchase');
reset role;
select tests.ok(tests.balance('iap_buyer') = 140, 'refunded diamonds are taken back');

-- Push notifications: tokens only through RPCs; only the database decides who gets what.
insert into public.profiles (id, username, display_name) values ('pn_host', 'pn_host', 'Ayesha'), ('pn_fan', 'pn_fan', 'Fan'), ('pn_muted', 'pn_muted', 'Muted'), ('pn_blocker', 'pn_blocker', 'Blocker');
insert into public.hosts (user_id) values ('pn_host');
insert into public.rooms (host_id, status, cover_url, title) values ('pn_host', 'offline', 'x', 'Chai & chat');
insert into public.follows (follower_id, followee_id) values ('pn_fan', 'pn_host'), ('pn_muted', 'pn_host'), ('pn_blocker', 'pn_host');
insert into public.user_blocks (blocker_id, blocked_id) values ('pn_blocker', 'pn_host');
select set_config('request.jwt.claims', '{"sub":"pn_fan"}', false);
set role authenticated;
select public.register_push_token('ExponentPushToken[fan-token-0001]', 'android');
select tests.fails($$select public.register_push_token('not-a-token', 'android')$$, '%invalid_push_token%', 'only Expo push tokens are stored');
select tests.fails($$select count(*) from public.push_tokens$$, '%permission denied%', 'nobody reads push tokens directly');
select tests.fails($$select public.internal_push_messages('notification', '1', 'x')$$, '%permission denied%', 'clients cannot read push messages');
reset role;
select set_config('request.jwt.claims', '{"sub":"pn_muted"}', false);
set role authenticated;
select public.set_notification_muted('lives', true);
reset role;
select set_config('request.jwt.claims', '', false);
update public.rooms set status = 'live' where host_id = 'pn_host';
select tests.ok((select count(*) from public.notifications where type = 'live_started' and user_id = 'pn_fan') = 1, 'followers are told the host is live');
select tests.ok((select count(*) from public.notifications where type = 'live_started' and user_id in ('pn_muted', 'pn_blocker')) = 0, 'muted and blocking followers are not told');
update public.rooms set status = 'offline' where host_id = 'pn_host';
update public.rooms set status = 'live' where host_id = 'pn_host';
select tests.ok((select count(*) from public.notifications where type = 'live_started' and user_id = 'pn_fan') = 1, 'a quick restart does not notify again');
insert into private.push_config (url, secret) values ('http://localhost/push-send', 'test-secret-test-secret-123');
set role service_role;
select tests.fails($$select public.internal_push_messages('live', (select id::text from public.rooms where host_id = 'pn_host'), 'wrong-secret')$$, '%forbidden%', 'push messages need the database secret');
select tests.ok((select jsonb_array_length(public.internal_push_messages('live', (select id::text from public.rooms where host_id = 'pn_host'), 'test-secret-test-secret-123'))) = 1, 'the live push goes to followers with a phone');
select tests.ok((select public.internal_push_messages('live', (select id::text from public.rooms where host_id = 'pn_host'), 'test-secret-test-secret-123') -> 0 ->> 'title') = 'Ayesha is live now', 'the push names the host');
reset role;
-- a DM still works with delivery configured (pg_net missing in tests: the push is skipped, the message is not)
select set_config('request.jwt.claims', '{"sub":"pn_host"}', false);
set role authenticated;
select public.send_direct_message('pn_fan', 'see you in my live');
reset role;
select set_config('request.jwt.claims', '', false);
select tests.ok((select count(*) from public.direct_messages where sender_id = 'pn_host') = 1, 'a push failure never blocks the message');
delete from private.push_config;

-- Recharge link (web, optionally an agency's): only the server function can look up or start a
-- payment; a payment through an agency's link carries the agency, so its margin is recorded.
insert into public.profiles (id, username, display_name, signup_country) values ('rc_buyer', 'rc_buyer', 'Recharge Buyer', 'PK'), ('rc_banned', 'rc_banned', 'Gone', 'PK'), ('rc_minor', 'rc_minor', 'Kid', 'PK');
update public.profiles set age_check = 'minor' where id = 'rc_minor';
insert into public.agencies (name, status, code) values ('Reseller Agency', 'active', '7319'); -- fixed code: a random one could collide with other test files' fixed codes
update public.profiles set status = 'banned' where id = 'rc_banned';
create temp table rc as select (select user_number from public.profiles where id = 'rc_buyer') as num,
  (select code from public.agencies where name = 'Reseller Agency') as code,
  (select id from public.coin_packages where region = 'PK' and active order by sort limit 1) as pkg;
grant select on rc to authenticated, service_role;
set role authenticated;
select tests.fails($$select public.internal_recharge_lookup((select num from rc))$$, '%permission denied%', 'clients cannot look up accounts for recharge');
select tests.fails($$select public.internal_create_recharge_payment((select num from rc), (select pkg from rc))$$, '%permission denied%', 'clients cannot start a recharge payment');
reset role;
set role service_role;
select tests.ok((public.internal_recharge_lookup((select num from rc), (select code from rc)) ->> 'agency') = 'Reseller Agency', 'the link shows which agency it belongs to');
select tests.ok((public.internal_recharge_lookup((select num from rc)) ->> 'name') = 'Recharge Buyer' and not (public.internal_recharge_lookup((select num from rc)) ? 'id'), 'lookup shows the name, never the account id');
select tests.fails($$select public.internal_recharge_lookup((select user_number from public.profiles where id = 'rc_banned'))$$, '%user_not_found%', 'banned accounts cannot be recharged');
select tests.fails($$select public.internal_recharge_lookup((select user_number from public.profiles where id = 'rc_minor'))$$, '%under_18%', 'minors cannot be recharged');
select tests.fails($$select public.internal_create_recharge_payment((select num from rc), (select pkg from rc), 'NOPE')$$, '%invalid_agency_code%', 'unknown agency codes are refused');
select public.internal_attach_payment_ref((public.internal_create_recharge_payment((select num from rc), (select pkg from rc), (select code from rc))).id, 'cs_recharge_1');
select tests.ok((select (public.internal_create_recharge_payment((select num from rc), (select pkg from rc), (select code from rc))).provider_ref) = 'cs_recharge_1', 'a retry returns the same payment');
select tests.ok((select agency_id = (select id from public.agencies where name = 'Reseller Agency') from public.payments where provider_ref = 'cs_recharge_1'), 'the payment carries the agency');
select tests.ok(((select public.internal_credit_payment('cs_recharge_1', 'pi_recharge_1', amount_minor, currency) from public.payments where provider_ref = 'cs_recharge_1') ->> 'credited')::boolean, 'Stripe''s confirmation credits it');
reset role;
select tests.ok(tests.balance('rc_buyer') = (select coins from public.coin_packages where id = (select pkg from rc)), 'the diamonds go to the ID that was paid for');
select tests.ok((select amount > 0 from public.platform_ledger l join public.payments p on l.ref_id = p.id::text where p.provider_ref = 'cs_recharge_1' and l.bucket = 'agency_margin'), 'the agency''s margin is recorded');
drop table rc;


-- Official resellers (JazzCash / Easypaisa at a discount): only the owner lists them; everyone sees
-- the active ones through list_resellers(), never the table itself.
insert into public.profiles (id, username, display_name, signup_country) values ('rs_a', 'rs_a', 'Reseller A', 'PK'), ('rs_b', 'rs_b', 'Reseller B', 'PK');
create temp table rs as select (select user_number from public.profiles where id = 'rs_a') as a, (select user_number from public.profiles where id = 'rs_b') as b;
grant select on rs to authenticated;
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.set_reseller((select a from rs), '03001234567', 'x')$$, '%forbidden%', 'users cannot make themselves resellers');
select tests.fails($$select * from public.resellers$$, '%permission denied%', 'the reseller table is not readable directly');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.fails($$select public.set_reseller((select a from rs), '12345', 'x')$$, '%invalid_whatsapp%', 'a WhatsApp number is required');
select public.set_reseller((select a from rs), '300 1234567', 'Lahore');
select public.set_reseller((select b from rs), '+923331234567', 'Karachi', 30, false);
select tests.ok((select whatsapp = '923001234567' and discount_pct = 30 from public.list_resellers() where user_number = (select a from rs)), 'local numbers are stored in international form');
select tests.ok((select count(*) from public.list_resellers() where user_number in ((select a from rs), (select b from rs))) = 2, 'owners also see inactive resellers');
-- Reseller stock: only the owner creates it; a reseller moves only what they hold, once per key.
select tests.fails($$select public.add_reseller_stock((select user_number from public.profiles where id = 'alice'), 1000)$$, '%not_a_reseller%', 'stock goes only to resellers');
select tests.ok(public.add_reseller_stock((select a from rs), 100000, 3000, 'first stock') = 100000, 'the owner adds stock and the rupees received');
select public.add_reseller_stock((select b from rs), 10000);
reset role;
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.add_reseller_stock((select a from rs), 1000)$$, '%forbidden%', 'users cannot create stock');
select tests.fails($$select public.reseller_send_diamonds((select a from rs), 10, 'alice-key-01')$$, '%not_a_reseller%', 'only resellers can send diamonds');
select tests.fails($$select * from public.reseller_stock_entries$$, '%permission denied%', 'the stock log is not readable directly');
reset role;
create temp table rs_before as select tests.balance('alice') as alice;
grant select on rs_before to authenticated;
select set_config('request.jwt.claims', '{"sub":"rs_a"}', false);
set role authenticated;
select tests.fails($$select public.reseller_send_diamonds((select user_number from public.profiles where id = 'alice'), 0, 'send-key-00')$$, '%invalid_amount%', 'zero is not a transfer');
select tests.fails($$select public.reseller_send_diamonds((select user_number from public.profiles where id = 'alice'), 100001, 'send-key-02')$$, '%insufficient_stock%', 'a reseller cannot send more than they hold');
select tests.ok((public.reseller_send_diamonds((select user_number from public.profiles where id = 'alice'), 25000, 'send-key-01') ->> 'stock')::bigint = 75000, 'sending takes the diamonds from stock');
select tests.ok((public.reseller_send_diamonds((select user_number from public.profiles where id = 'alice'), 25000, 'send-key-01') ->> 'stock')::bigint = 75000, 'a retried send moves nothing twice');
select tests.ok((public.my_reseller_stock() ->> 'stock')::bigint = 75000, 'the reseller sees their stock');
select tests.ok((public.reseller_send_diamonds((select a from rs), 10, 'send-key-03') ->> 'stock')::bigint = 74990, 'a reseller may send stock to their own wallet (owner decision)');
reset role;
select tests.ok((select count(*) = 1 from public.reseller_stock_entries where idempotency_key = 'send-key-03' and recipient_id = reseller_id and kind = 'sent'), 'a self-send is recorded like any send');
select tests.ok(tests.balance('alice') = (select alice from rs_before) + 25000, 'the buyer gets the diamonds exactly once');
select tests.ok((select count(*) = 1 from public.coin_transactions where user_id = 'alice' and kind = 'reseller'), 'the buyer''s ledger shows one reseller credit');
select set_config('request.jwt.claims', '{"sub":"rs_b"}', false);
set role authenticated;
select tests.fails($$select public.reseller_send_diamonds((select user_number from public.profiles where id = 'alice'), 10, 'send-key-04')$$, '%not_a_reseller%', 'an inactive reseller cannot send');
reset role;
drop table rs_before;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
reset role;
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.ok((select count(*) from public.list_resellers()) = 1 and (select display_name from public.list_resellers()) = 'Reseller A', 'users see only active resellers');
reset role;
update public.profiles set status = 'banned' where id = 'rs_a';
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.ok((select count(*) from public.list_resellers()) = 0, 'a banned reseller is no longer listed');
reset role;
update public.profiles set status = 'active' where id = 'rs_a';
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.remove_reseller((select a from rs));
select tests.fails($$select public.remove_reseller((select a from rs))$$, '%not_found%', 'a removed reseller is gone');
reset role;
drop table rs;


-- Agency diamond balance: only the owner tops it up; the agency's admin/manager sends from it once per
-- key, never more than it holds; agents and outsiders can't; a suspended agency can't send.
insert into public.profiles (id, username, display_name, signup_country) values
  ('ab_mgr', 'ab_mgr', 'Agency Boss', 'PK'), ('ab_agent', 'ab_agent', 'Agency Agent', 'PK'), ('ab_buyer', 'ab_buyer', 'Buyer', 'PK');
-- Free the fixed code first: earlier tests create agencies with random 4-digit codes.
update public.agencies set code = '9' || substr(code, 2) where code = '5517' and name <> 'Balance Agency';
insert into public.agencies (name, status, code, manager_id) values ('Balance Agency', 'active', '5517', 'ab_mgr');
insert into public.agency_members (agency_id, user_id, member_role)
  select id, 'ab_agent', 'agent' from public.agencies where name = 'Balance Agency';
create temp table ab as select (select id from public.agencies where name = 'Balance Agency') as agency,
  (select user_number from public.profiles where id = 'ab_buyer') as buyer;
grant select on ab to authenticated;
select set_config('request.jwt.claims', '{"sub":"ab_mgr"}', false);
set role authenticated;
select tests.fails($$select public.add_agency_balance((select agency from ab), 1000)$$, '%forbidden%', 'an agency cannot top itself up');
select tests.fails($$select public.agency_send_diamonds((select agency from ab), (select buyer from ab), 10, 'ab-key-0001')$$, '%insufficient_balance%', 'an empty agency cannot send');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.ok(public.add_agency_balance((select agency from ab), 100000, 3000, 'first top-up') = 100000, 'the owner tops up the agency balance');
reset role;
select set_config('request.jwt.claims', '{"sub":"ab_agent"}', false);
set role authenticated;
select tests.fails($$select public.agency_send_diamonds((select agency from ab), (select buyer from ab), 10, 'ab-key-0002')$$, '%forbidden%', 'agents cannot send diamonds');
select tests.fails($$select public.agency_balance((select agency from ab))$$, '%forbidden%', 'agents cannot see the balance');
select tests.fails($$select * from public.agency_balance_entries$$, '%permission denied%', 'the balance log is not readable directly');
select tests.fails($$select diamond_balance from public.agencies$$, '%permission denied%', 'agents cannot read the balance column');
select tests.ok((select count(*) = 1 from public.agencies where name = 'Balance Agency'), 'agents still see their agency');
reset role;
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.agency_send_diamonds((select agency from ab), (select buyer from ab), 10, 'ab-key-0003')$$, '%forbidden%', 'outsiders cannot send from an agency');
reset role;
select set_config('request.jwt.claims', '{"sub":"ab_mgr"}', false);
set role authenticated;
select tests.fails($$select public.agency_send_diamonds((select agency from ab), (select buyer from ab), 100001, 'ab-key-0004')$$, '%insufficient_balance%', 'an agency cannot send more than it holds');
select tests.ok((public.agency_send_diamonds((select agency from ab), (select buyer from ab), 40000, 'ab-key-0005') ->> 'balance')::bigint = 60000, 'sending takes the diamonds from the agency balance');
select tests.ok((public.agency_send_diamonds((select agency from ab), (select buyer from ab), 40000, 'ab-key-0005') ->> 'balance')::bigint = 60000, 'a retried agency send moves nothing twice');
select tests.ok((public.agency_balance((select agency from ab)) ->> 'balance')::bigint = 60000, 'the agency manager sees the balance');
select tests.ok((public.agency_send_diamonds((select agency from ab), (select user_number from public.profiles where id = 'ab_mgr'), 100, 'ab-key-self') ->> 'balance')::bigint = 59900, 'the agency owner may send to their own wallet (owner decision)');
reset role;
select tests.ok(tests.balance('ab_buyer') = 40000, 'the buyer gets the agency''s diamonds exactly once');
select tests.ok(tests.balance('ab_mgr') = 100, 'the agency owner''s self-send lands in their wallet');
select tests.ok((select count(*) = 1 from public.coin_transactions where user_id = 'ab_buyer' and kind = 'agency'), 'the buyer''s ledger shows one agency credit');
update public.agencies set status = 'suspended' where id = (select agency from ab);
select set_config('request.jwt.claims', '{"sub":"ab_mgr"}', false);
set role authenticated;
select tests.fails($$select public.agency_send_diamonds((select agency from ab), (select buyer from ab), 10, 'ab-key-0006')$$, '%agency_inactive%', 'a suspended agency cannot send');
reset role;
drop table ab;


-- Social profile: gallery only through the RPCs (own folder, max 6), visitors counted once per
-- viewer per day and never readable, and the profile card shows the host's agency by name.
insert into public.profiles (id, username, signup_country) values ('sp_host', 'sp_host', 'PK'), ('sp_fan', 'sp_fan', 'PK'), ('sp_fan2', 'sp_fan2', 'PK');
insert into public.agencies (name, status, code) values ('Zentro', 'active', '6402');
insert into public.hosts (user_id, agency_id) values ('sp_host', (select id from public.agencies where name = 'Zentro'));
update public.platform_settings set value = value || '{"avatars_base": "https://cdn.test/avatars"}' where key = 'media';
select set_config('request.jwt.claims', '{"sub":"sp_host"}', false);
set role authenticated;
select tests.fails($$insert into public.profile_photos (user_id, path, url) values ('sp_host', 'sp_host/a.jpg', 'https://evil.example/a.jpg')$$, '%permission denied%', 'clients cannot write gallery rows');
select tests.fails($$select public.add_profile_photo('sp_fan/a.jpg')$$, '%invalid_photo%', 'photos only from your own folder');
select public.add_profile_photo('sp_host/p' || g || '.jpg') from generate_series(1, 6) g;
select tests.fails($$select public.add_profile_photo('sp_host/p7.jpg')$$, '%photo_limit%', 'at most 6 photos');
select public.set_cover_photo((select id from public.profile_photos where path = 'sp_host/p4.jpg'));
select tests.ok((select path from public.profile_photos where user_id = 'sp_host' order by position, id limit 1) = 'sp_host/p4.jpg', 'the chosen photo becomes the cover');
select tests.ok((public.profile_card('sp_host') ->> 'agency') = 'Zentro', 'the profile shows the host''s agency by name');
select public.record_profile_view('sp_host');
select tests.ok((public.profile_card('sp_host') ->> 'visitors')::int = 0, 'your own visits do not count');
reset role;
select set_config('request.jwt.claims', '{"sub":"sp_fan"}', false);
set role authenticated;
select tests.fails($$select public.remove_profile_photo((select id from public.profile_photos where path = 'sp_host/p1.jpg'))$$, '%not_found%', 'you cannot remove someone else''s photo');
select public.record_profile_view('sp_host');
select public.record_profile_view('sp_host');
select tests.fails($$select * from public.profile_views$$, '%permission denied%', 'who visited is private');
reset role;
select set_config('request.jwt.claims', '{"sub":"sp_fan2"}', false);
set role authenticated;
select public.record_profile_view('sp_host');
select tests.ok((public.profile_card('sp_host') ->> 'visitors')::int = 2, 'one visit per viewer per day');
select tests.ok(public.profile_card('nobody_here') is null, 'unknown profiles have no card');
select tests.ok(jsonb_array_length(public.my_profile_visitors() -> 'visitors') = 0, 'you only see your own visitors, not the host''s');
reset role;
select set_config('request.jwt.claims', '{"sub":"sp_host"}', false);
set role authenticated;
select tests.ok(jsonb_array_length(public.my_profile_visitors() -> 'visitors') = 2, 'the owner sees each visitor once');
select tests.ok((public.my_profile_visitors() ->> 'total')::int = 2 and (public.my_profile_visitors() ->> 'today')::int = 2, 'totals: visit days ever and people today');
select tests.ok((public.my_profile_visitors() -> 'visitors' -> 0 ->> 'last_at') is not null, 'each visitor has the time of the visit');
insert into public.user_blocks (blocked_id) values ('sp_fan2');
select tests.ok(not exists (select 1 from jsonb_array_elements(public.my_profile_visitors() -> 'visitors') e where e ->> 'viewer_id' = 'sp_fan2'), 'blocked people are left out of visitors');
delete from public.user_blocks where blocker_id = 'sp_host' and blocked_id = 'sp_fan2';
reset role;
select tests.ok(not has_function_privilege('anon', 'public.my_profile_visitors(int)', 'execute'), 'signed-out callers cannot list visitors');
update public.agencies set status = 'suspended' where name = 'Zentro';
select set_config('request.jwt.claims', '{"sub":"sp_fan"}', false);
set role authenticated;
select tests.ok((public.profile_card('sp_host') ->> 'agency') is null, 'a suspended agency is not shown');
reset role;
update public.profiles set deleted_at = now() where id = 'sp_host';
select tests.ok(not exists (select 1 from public.profile_photos where user_id = 'sp_host') and not exists (select 1 from public.profile_views where user_id = 'sp_host'), 'a deleted account''s photos and visits are removed');

-- Agency commission and owner share: 100,000 beans = Rs 3,000; host Rs 2,500, agency Rs 100, owner
-- Rs 400. Shares reach the agency owner's and owner's Earnings as beans once the withdrawal is paid,
-- and they withdraw them like hosts once verified (no second share).
insert into public.profiles (id, username, role) values ('ac_host', 'ac_host', 'HOST'), ('ac_mgr', 'ac_mgr', 'USER'), ('ac_solo', 'ac_solo', 'HOST');
insert into public.agencies (name, status, code, manager_id) values ('Commission Agency', 'active', '7731', 'ac_mgr');
insert into public.hosts (user_id, agency_id, verification_status) values
  ('ac_host', (select id from public.agencies where name = 'Commission Agency'), 'approved'), ('ac_solo', null, 'approved');
insert into public.creator_earnings (host_id, balance, lifetime) values ('ac_host', 200000, 200000), ('ac_solo', 100000, 100000);
create temp table ac as select (select id from public.agencies where name = 'Commission Agency') as agency;
grant select on ac to authenticated;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.set_platform_setting('withdrawal', '{"pkr_per_coin": 0.025, "value_pkr_per_coin": 0.03, "agency_pkr_per_coin": 0.001, "min_coins": 1000, "hold_days": 0, "owner_user_id": "owner"}');
reset role;
select set_config('request.jwt.claims', '{"sub":"ac_host"}', false);
set role authenticated;
select public.request_withdrawal(100000, '{"type":"easypaisa","account":"03001234567"}');
reset role;
select tests.ok((select amount_minor = 250000 and agency_amount_minor = 10000 and owner_amount_minor = 40000 and agency_id = (select agency from ac)
                 from public.withdrawals where host_id = 'ac_host'), 'host Rs 2,500, agency Rs 100, owner Rs 400 per 100,000 beans');
select set_config('request.jwt.claims', '{"sub":"ac_solo"}', false);
set role authenticated;
select public.request_withdrawal(100000, '{"type":"easypaisa","account":"03001234567"}');
reset role;
select tests.ok((select agency_amount_minor = 0 and owner_amount_minor = 40000 and agency_id is null from public.withdrawals where host_id = 'ac_solo'), 'no agency: the owner still gets only Rs 400, the agency''s Rs 100 goes unclaimed');
select set_config('request.jwt.claims', '{"sub":"ac_mgr"}', false);
set role authenticated;
select tests.ok((public.agency_commission((select agency from ac)) ->> 'earned_minor')::bigint = 0
                and (public.agency_commission((select agency from ac)) ->> 'pending_minor')::bigint = 10000, 'unpaid withdrawals are pending, not earned');
select tests.fails($$select public.request_withdrawal(1000, '{"type":"easypaisa","account":"03001234567"}')$$, '%verification_required%', 'an unverified agency owner cannot withdraw');
reset role;
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.agency_commission((select agency from ac))$$, '%forbidden%', 'outsiders cannot see an agency''s commission');
reset role;
select tests.ok(coalesce((select commission_balance from public.creator_earnings where host_id = 'owner'), 0) = 0, 'no owner share before payment');
update public.withdrawals set status = 'paid' where host_id = 'ac_host';
update public.withdrawals set status = 'paid' where host_id = 'ac_host'; -- paid twice: credited once
select tests.ok((select balance = 4000 and commission_balance = 4000 from public.creator_earnings where host_id = 'ac_mgr'), 'the agency owner gets Rs 100 as 4,000 beans');
select tests.ok((select count(*) = 1 from public.earning_entries where host_id = 'ac_mgr' and kind = 'agency_commission'), 'the agency share is credited once');
select tests.ok((select commission_balance = 16000 from public.creator_earnings where host_id = 'owner'), 'the owner gets Rs 400 as 16,000 beans');
-- Agency center Data tab (agency_stats): owner/managers see their own numbers, nobody else does.
select set_config('request.jwt.claims', '{"sub":"ac_mgr"}', false);
set role authenticated;
select tests.ok((public.agency_stats((select agency from ac), 30) -> 'totals' ->> 'commission_minor')::bigint = 10000
                and (public.agency_stats((select agency from ac), 30) ->> 'rate_pct')::numeric = 4
                and jsonb_array_length(public.agency_stats((select agency from ac), 30) -> 'days') = 30, 'agency stats: paid commission, 4% rate, 30 days');
reset role;
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.agency_stats((select agency from ac), 30)$$, '%forbidden%', 'outsiders cannot see an agency''s stats');
reset role;
select set_config('request.jwt.claims', '{"sub":"ac_host"}', false);
set role authenticated;
select tests.fails($$select public.agency_stats((select agency from ac), 30)$$, '%forbidden%', 'an agency''s hosts cannot see its stats');
reset role;
-- Country owner tag: only platform admins set an agency's country; anyone can read an owner's tag.
select set_config('request.jwt.claims', '{"sub":"ac_mgr"}', false);
set role authenticated;
select tests.fails($$select public.admin_set_agency_country((select agency from ac), 'IN')$$, '%forbidden%', 'an agency owner cannot change their own country');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.admin_set_agency_country((select agency from ac), 'pk');
select tests.fails($$select public.admin_set_agency_country((select agency from ac), 'Pakistan')$$, '%invalid_country%', 'agency country must be a 2-letter code');
reset role;
set role authenticated;
select tests.ok(public.agency_owner_country('ac_mgr') = 'PK' and public.agency_owner_country('ac_host') is null, 'owner tag shows the agency country, only for owners');
reset role;
update public.agencies set status = 'suspended' where id = (select agency from ac);
select tests.ok(public.agency_owner_country('ac_mgr') is null, 'a suspended agency''s owner has no tag');
update public.agencies set status = 'active' where id = (select agency from ac);
select set_config('request.jwt.claims', '{"sub":"ac_mgr"}', false);
set role authenticated;
do $$ begin update public.agencies set country = 'IN' where id = (select agency from ac); exception when others then null; end $$;
reset role;
select tests.ok((select country = 'PK' from public.agencies where id = (select agency from ac)), 'an agency owner cannot write agencies.country directly');
select set_config('request.jwt.claims', '{"sub":"ac_mgr"}', false);
set role authenticated;
select tests.fails($$select public.request_withdrawal(4000, '{"type":"jazzcash","account":"03001234567"}')$$, '%verification_required%', 'shares collect, but cashing out needs verification');
reset role;
insert into public.hosts (user_id, verification_status) values ('ac_mgr', 'approved'); -- the agency owner verifies with Didit
select set_config('request.jwt.claims', '{"sub":"ac_mgr"}', false);
set role authenticated;
select tests.fails($$select public.request_withdrawal(4001, '{"type":"jazzcash","account":"03001234567"}')$$, '%insufficient_earnings%', 'cannot withdraw more than the commission');
select public.request_withdrawal(4000, '{"type":"jazzcash","account":"03001234567"}');
reset role;
select tests.ok((select amount_minor = 10000 and agency_amount_minor = 0 and owner_amount_minor = 0 and commission_coins = 4000
                 from public.withdrawals where host_id = 'ac_mgr'), 'the agency owner withdraws Rs 100, with no second share');
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.review_withdrawal((select id from public.withdrawals where host_id = 'ac_mgr'), false, 'wrong number');
reset role;
select tests.ok((select balance = 4000 and commission_balance = 4000 and held = 0 from public.creator_earnings where host_id = 'ac_mgr'), 'a rejected commission withdrawal returns commission beans');
select set_config('request.jwt.claims', '{"sub":"ac_mgr"}', false);
set role authenticated;
select tests.fails($$update public.creator_earnings set commission_balance = 999999$$, '%permission denied%', 'commission balance is not client-writable');
reset role;
drop table ac;

-- Voice party layout: only the host sets it, only known layouts, no direct writes.
select tests.ok((select party_layout = 'spotlight' from public.rooms where host_id = 'bob'), 'parties start in the spotlight layout');
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select public.set_party_layout('round');
select tests.fails($$select public.set_party_layout('stage')$$, '%invalid_layout%', 'unknown party layouts are refused');
select tests.fails($$update public.rooms set party_layout = 'spotlight' where host_id = 'bob'$$, '%permission denied%', 'the layout is not client-writable');
reset role;
select tests.ok((select party_layout = 'round' from public.rooms where host_id = 'bob'), 'the host switches the party layout');
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.set_party_layout('round')$$, '%not_a_host%', 'a viewer cannot change a party layout');
reset role;

-- VIP membership: only the Stripe webhook writes it; members read their own row; others see only the tier.
select tests.ok((select value->>'vip' is null from public.platform_settings where key = 'vip_plans'), 'VIP is not on sale until the owner sets prices');
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$insert into public.vip_memberships (user_id, tier, status) values ('alice', 'diamond', 'active')$$, '%permission denied%', 'clients cannot give themselves VIP');
select tests.fails($$select public.internal_set_vip('alice', 'diamond', 'active', now() + interval '30 days', 'cus_x', 'sub_x')$$, '%permission denied%', 'clients cannot call the VIP webhook function');
reset role;
select public.internal_set_vip('alice', 'super', 'active', now() + interval '30 days', 'cus_alice', 'sub_alice');
select tests.fails($$select public.internal_set_vip('alice', 'gold', 'active', now(), null, 'sub_alice')$$, '%invalid_tier%', 'unknown VIP tiers are refused');
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.ok((select tier = 'super' and status = 'active' from public.vip_memberships where user_id = 'alice'), 'a member sees their own VIP');
select tests.fails($$update public.vip_memberships set tier = 'diamond' where user_id = 'alice'$$, '%permission denied%', 'members cannot upgrade themselves');
reset role;
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.ok((select count(*) = 0 from public.vip_memberships where user_id = 'alice'), 'others cannot read billing rows');
select tests.ok(public.vip_tier('alice') = 'super', 'anyone can see a member''s VIP tier');
reset role;
select public.internal_set_vip('alice', 'diamond', 'canceled', now() + interval '30 days', 'cus_alice', 'sub_old'); -- a late event from an older subscription
select tests.ok(public.vip_tier('alice') = 'super', 'an old subscription cannot cancel the current one');
select public.internal_set_vip('alice', 'super', 'canceled', now(), 'cus_alice', 'sub_alice');
select tests.ok(public.vip_tier('alice') is null, 'a cancelled VIP no longer shows');

-- Join an agency with its code: hosts only, active agencies only, no self-service switching.
insert into public.profiles (id, username) values ('ja_host', 'ja_host'), ('ja_viewer', 'ja_viewer');
insert into public.hosts (user_id) values ('ja_host');
insert into public.agencies (name, status, code) values ('Join Agency', 'active', '8642'), ('Other Agency', 'active', '8643'), ('Closed Agency', 'suspended', '8644');
select set_config('request.jwt.claims', '{"sub":"ja_viewer"}', false);
set role authenticated;
select tests.fails($$select public.join_agency('8642')$$, '%not_a_host%', 'only hosts can join an agency');
reset role;
select set_config('request.jwt.claims', '{"sub":"ja_host"}', false);
set role authenticated;
select tests.fails($$select public.join_agency('0000')$$, '%invalid_agency_code%', 'a wrong agency code is refused');
select tests.fails($$select public.join_agency('8644')$$, '%invalid_agency_code%', 'a suspended agency cannot be joined');
select tests.ok((public.join_agency(' 8642 ') ->> 'joined')::boolean, 'a host joins an agency with its code');
select tests.ok(public.my_agency() ->> 'name' = 'Join Agency', 'the host sees their agency name');
select tests.fails($$select public.join_agency('8643')$$, '%already_has_agency%', 'switching agencies is not self-service');
select tests.fails($$update public.hosts set agency_id = null where user_id = 'ja_host'$$, '%permission denied%', 'hosts cannot leave or change agency directly');
reset role;
select tests.ok((select a.code = '8642' from public.hosts h join public.agencies a on a.id = h.agency_id where h.user_id = 'ja_host'), 'the join is stored');

-- Create an agency: verified 18+ users ask; only a platform admin approves; no client writes.
insert into public.profiles (id, username) values ('ca_user', 'ca_user'), ('ca_kid', 'ca_kid'), ('ca_new', 'ca_new');
update public.profiles set age_check = 'adult', verified_at = now() where id = 'ca_user';
update public.profiles set age_check = 'minor', verified_at = now() where id = 'ca_kid';
update public.profiles set age_check = 'adult' where id = 'ca_new';
select set_config('request.jwt.claims', '{"sub":"ca_kid"}', false);
set role authenticated;
select tests.fails($$select public.request_agency('Kid Agency', '03001234567', 'Lahore')$$, '%under_18%', 'under-18s cannot ask for an agency');
reset role;
select set_config('request.jwt.claims', '{"sub":"ca_new"}', false);
set role authenticated;
select tests.fails($$select public.request_agency('New Agency', '03001234567', 'Lahore')$$, '%id_not_verified%', 'an agency needs a verified ID');
reset role;
select set_config('request.jwt.claims', '{"sub":"ca_user"}', false);
set role authenticated;
select tests.fails($$select public.request_agency('Star Agency', '12', 'Lahore')$$, '%invalid_whatsapp%', 'a WhatsApp number is required');
select tests.ok((public.request_agency('Star Agency', '0300 1234567', 'Lahore')).status = 'pending', 'a verified adult sends an agency request');
select tests.fails($$select public.request_agency('Second Agency', '03001234567', 'Lahore')$$, '%agency_request_pending%', 'one open request at a time');
select tests.fails($$insert into public.agency_requests (user_id, name, whatsapp, city) values ('ca_user', 'X Agency', '03001234567', 'Lahore')$$, '%permission denied%', 'requests are not client-writable');
select tests.fails($$update public.agency_requests set status = 'approved' where user_id = 'ca_user'$$, '%permission denied%', 'applicants cannot approve themselves');
select tests.fails($$select public.review_agency_request((select id from public.agency_requests where user_id = 'ca_user'), true)$$, '%forbidden%', 'applicants cannot call the review');
select tests.fails($$select public.agency_requests_admin()$$, '%forbidden%', 'only admins list requests');
select tests.fails($$select public.set_agency_status((select id from public.agencies limit 1), 'suspended')$$, '%forbidden%', 'only admins suspend agencies');
select tests.ok((select count(*) = 1 from public.agency_requests where user_id = 'ca_user'), 'the applicant sees their request');
reset role;
select set_config('request.jwt.claims', '{"sub":"ca_new"}', false);
set role authenticated;
select tests.ok((select count(*) = 0 from public.agency_requests where user_id = 'ca_user'), 'others cannot see a request');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.ok(jsonb_array_length(public.agency_requests_admin('pending')) >= 1, 'admins list open requests');
select tests.ok(public.review_agency_request((select id from public.agency_requests where user_id = 'ca_user'), true) ->> 'status' = 'approved', 'an admin approves the request');
select tests.fails($$select public.review_agency_request((select id from public.agency_requests where user_id = 'ca_user'), false)$$, '%request_not_pending%', 'a request is reviewed once');
reset role;
select tests.ok((select r.agency_id = m.agency_id and m.member_role = 'admin' from public.agency_requests r join public.agency_members m on m.user_id = r.user_id where r.user_id = 'ca_user'),
  'approval makes the applicant the agency owner');
select tests.ok((select a.code ~ '^[1-9][0-9]{3}$' from public.agency_requests r join public.agencies a on a.id = r.agency_id where r.user_id = 'ca_user'), 'the new agency has a 4-digit code');
select tests.ok((select count(*) = 1 from public.notifications where user_id = 'ca_user' and type = 'agency_approved'), 'the applicant is notified');
select set_config('request.jwt.claims', '{"sub":"ca_user"}', false);
set role authenticated;
select tests.fails($$select public.request_agency('Third Agency', '03001234567', 'Lahore')$$, '%already_runs_agency%', 'agency owners cannot ask for another');
select tests.ok(public.agency_preview((select a.code from public.agencies a join public.agency_requests r on r.agency_id = a.id where r.user_id = 'ca_user')) ->> 'name' = 'Star Agency', 'a code shows the agency name');
select tests.fails($$select public.agency_preview('0000')$$, '%invalid_agency_code%', 'a wrong code shows nothing');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.set_agency_status((select agency_id from public.agency_requests where user_id = 'ca_user'), 'suspended');
reset role;
select tests.ok((select a.status = 'suspended' from public.agencies a join public.agency_requests r on r.agency_id = a.id where r.user_id = 'ca_user'), 'an admin suspends an agency');

-- Launch pages: data export is own-data only; refund list and support replies are admin-only.
insert into public.profiles (id, username) values ('lx_user', 'lx_user'), ('lx_other', 'lx_other');
insert into public.direct_messages (sender_id, recipient_id, body) values ('lx_other', 'alice', 'private to other');
insert into public.support_tickets (user_id, subject, body) values ('lx_user', 'Help please', 'My gift did not arrive');
select set_config('request.jwt.claims', '{"sub":"lx_user"}', false);
set role authenticated;
select tests.ok((public.export_my_data() -> 'profile' ->> 'id') = 'lx_user', 'export contains my profile');
select tests.ok(jsonb_array_length(public.export_my_data() -> 'direct_messages') = 0, 'export never includes other people''s messages');
select public.export_my_data();
select tests.fails($$select public.export_my_data()$$, '%rate_limited%', 'exports are limited to 3 a day');
select tests.fails($$select public.refund_requests_admin()$$, '%forbidden%', 'users cannot list refund requests');
select tests.fails($$select public.answer_support_ticket((select id from public.support_tickets where user_id = 'lx_user'), 'hi')$$, '%forbidden%', 'users cannot answer tickets');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.ok(jsonb_typeof(public.refund_requests_admin()) = 'array', 'admins list refund requests');
select tests.fails($$select public.answer_support_ticket((select id from public.support_tickets where user_id = 'lx_user'), '  ')$$, '%reply_required%', 'an empty reply is refused');
select tests.ok((public.answer_support_ticket((select id from public.support_tickets where user_id = 'lx_user'), 'We added the gift back.')).status = 'answered', 'an admin answers a ticket');
reset role;
select tests.ok((select count(*) = 1 from public.notifications where user_id = 'lx_user' and type = 'support'), 'the user is told about the reply');

-- GraphQL + n8n: the automation views are for the n8n role only; events never break inserts.
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select * from automation.pending_queue$$, '%permission denied%', 'users cannot read the automation views');
select tests.fails($$select * from private.automation_config$$, '%permission denied%', 'users cannot read the n8n webhook secret');
reset role;
grant usage on schema tests to automation_reader;
grant execute on all functions in schema tests to automation_reader;
set role automation_reader;
select tests.ok((select host_applications >= 0 from automation.pending_queue), 'the n8n role reads the pending queue');
select tests.ok((select signups >= 0 from automation.daily_kpis), 'the n8n role reads daily totals');
select tests.fails($$select count(*) from public.payments$$, '%permission denied%', 'the n8n role cannot read payment rows');
select tests.fails($$select count(*) from public.profiles$$, '%permission denied%', 'the n8n role cannot read profiles');
reset role;
insert into private.automation_config (webhook_url, secret, enabled) values ('https://n8n.example.com/webhook/zynalive', repeat('s', 40), true)
  on conflict (id) do update set enabled = true;
insert into public.support_tickets (user_id, subject, body) values ('alice', 'Event test', 'An insert with automations on');
select tests.ok(exists (select 1 from public.support_tickets where subject = 'Event test'), 'inserts succeed with automations on (even without pg_net)');
update private.automation_config set enabled = false;

-- Admin console batch 1: admins only; lift, suspend and end-live are audited and need a reason.
insert into public.profiles (id, username, display_name) values ('cons_host', 'cons_host', 'Consolehost Zeta'), ('cons_user', 'cons_user', 'Consoleuser Zeta');
insert into public.hosts (user_id) values ('cons_host');
select set_config('request.jwt.claims', '{"sub":"cons_user"}', false);
set role authenticated;
select tests.fails($$select public.admin_users('ac')$$, '%forbidden%', 'users cannot search users');
select tests.fails($$select public.admin_user_detail('cons_host')$$, '%forbidden%', 'users cannot open user details');
select tests.fails($$select public.admin_hosts()$$, '%forbidden%', 'users cannot list hosts');
select tests.fails($$select public.admin_live_rooms()$$, '%forbidden%', 'users cannot list live rooms');
select tests.fails($$select public.admin_payments()$$, '%forbidden%', 'users cannot list payments');
select tests.fails($$select public.admin_set_host_status('cons_host', 'suspended', 'spam')$$, '%forbidden%', 'users cannot suspend hosts');
select tests.fails($$select public.admin_lift_restriction('cons_user', 'ok now')$$, '%forbidden%', 'users cannot lift bans');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.ok(jsonb_array_length(public.admin_users('Zeta')) = 2, 'admins search users by name');
select tests.ok(public.admin_user_detail('cons_host') -> 'host' ->> 'status' = 'active', 'admins see host details');
select tests.fails($$select public.admin_set_host_status('cons_host', 'suspended', '')$$, '%reason_required%', 'suspending needs a reason');
select public.admin_set_host_status('cons_host', 'suspended', 'Repeated spam');
select public.apply_moderation_action('cons_user', 'temp_ban', 'Abuse in chat', 24);
select public.admin_lift_restriction('cons_user', 'Appeal accepted');
select tests.fails($$select public.admin_lift_restriction('cons_user', 'again')$$, '%not_restricted%', 'lifting an active account is refused');
select tests.ok(jsonb_typeof(public.admin_live_rooms()) = 'array', 'admins list live rooms');
select tests.ok(jsonb_typeof(public.admin_payments(null, 'paid')) = 'array', 'admins list payments');
reset role;
select tests.ok((select status = 'suspended' from public.hosts where user_id = 'cons_host'), 'the host is suspended');
select tests.ok((select status = 'active' and status_until is null from public.profiles where id = 'cons_user'), 'the ban is lifted');
select tests.ok((select count(*) = 1 from public.audit_logs where action = 'moderation_lifted' and target_id = 'cons_user'), 'lifting is audited');

-- Admin console batch 2: catalogue, audit log and word filters are admin-only and audited.
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.admin_upsert_coin_package(null, 'Free', 999999, 1, 'pkr', 'PK')$$, '%forbidden%', 'users cannot add diamond packages');
select tests.fails($$select public.admin_upsert_gift(1, 'Rose', 'R', 1)$$, '%forbidden%', 'users cannot change gift prices');
select tests.fails($$select public.admin_audit_log()$$, '%forbidden%', 'users cannot read the audit log');
select tests.fails($$select public.admin_set_word_filter('hello', 'block')$$, '%forbidden%', 'users cannot change word filters');
select tests.fails($$update public.gift_catalog set coin_price = 1$$, '%permission denied%', 'gift prices are not client-writable');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.fails($$select public.admin_upsert_coin_package(null, 'Bad', 100, 0, 'pkr', 'PK')$$, '%invalid_amount%', 'a package needs a price');
select tests.fails($$select public.admin_upsert_coin_package(null, 'Bad', 100, 500, 'pkr', 'XX')$$, '%invalid_region%', 'a package needs a real region');
select tests.ok((public.admin_upsert_coin_package(null, 'Test pack', 100, 50000, 'PKR', 'PK', false, 99)).currency = 'pkr', 'admins add a diamond package');
select tests.ok((public.admin_upsert_gift(null, 'Test gift', 'TG', 7, false, 99)).coin_price = 7, 'admins add a gift');
select tests.fails($$select public.admin_upsert_frame('test_frame', 'Test', '{"colors": ["red"]}', 10, 30)$$, '%invalid_style%', 'frame colours must be hex');
select tests.ok((public.admin_upsert_frame('test_frame', 'Test', '{"colors": ["#FFAA00"]}', 10, 30, false)).id = 'test_frame', 'admins add a frame');
select tests.ok((public.admin_set_word_filter('  BadWord ', 'block')).term = 'badword', 'word filters are stored in lower case');
select public.admin_remove_word_filter('badword');
select tests.ok(jsonb_array_length(public.admin_audit_log('gift_saved')) >= 1, 'catalogue changes are audited');
select tests.ok(jsonb_typeof(public.admin_coin_packages()) = 'array' and jsonb_typeof(public.admin_gifts()) = 'array' and jsonb_typeof(public.admin_frames()) = 'array', 'admins list the catalogue');
reset role;

---------------------------------------------------------------------------------------
-- X · Y · Z game: the deal is secret until bets close and clients can't write points or bets
---------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.fails($$select cards from public.xyz_rounds$$, '%permission denied%', 'xyz: clients cannot read the deal');
select tests.fails($$update public.xyz_players set points = 1000000$$, '%permission denied%', 'xyz: clients cannot change points');
select tests.fails($$insert into public.xyz_bets (round_no, user_id, seat, amount) values (1, 'owner', 'X', 100)$$, '%permission denied%', 'xyz: clients cannot write bets');
select tests.fails($$select public.xyz_bet('X', 1000000)$$, '%invalid_amount%', 'xyz: only fixed chip amounts');
select tests.fails($$select public.xyz_bet('X', 100, 'cash')$$, '%invalid_action%', 'xyz: currency must be points or diamonds');
select tests.ok((select (s ->> 'phase') = 'result' or (s -> 'cards') = 'null'::jsonb from (select public.xyz_state() s) x), 'xyz: cards hidden while picking');
reset role;
delete from public.xyz_bets; delete from public.xyz_players; delete from public.xyz_rounds;

---------------------------------------------------------------------------------------
-- Staff password reset: only platform admins, only staff accounts, never the owner or yourself
---------------------------------------------------------------------------------------
insert into public.profiles (id, username, display_name) values ('pw_reseller', 'pw_reseller', 'PW Reseller'), ('pw_user', 'pw_user', 'PW User'), ('pw_super', 'pw_super', 'PW Super');
insert into public.resellers (user_id, whatsapp) values ('pw_reseller', '923001234567');
update public.profiles set role = 'SUPER_ADMIN' where id = 'pw_super';
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.fails($$select public.internal_staff_password_reset('owner', 'pw_reseller')$$, '%permission denied%', 'pw reset: clients cannot call it directly (Edge Function only)');
reset role;
select tests.fails($$select public.internal_staff_password_reset('pw_user', 'pw_reseller')$$, '%forbidden%', 'pw reset: non-admins cannot reset');
select tests.fails($$select public.internal_staff_password_reset('owner', 'pw_user')$$, '%not_staff%', 'pw reset: ordinary users reset their own password');
select tests.fails($$select public.internal_staff_password_reset('owner', 'owner')$$, '%not_yourself%', 'pw reset: not your own account');
select tests.fails($$select public.internal_staff_password_reset('pw_super', 'owner')$$, '%forbidden%', 'pw reset: nobody resets the owner');
select tests.ok((public.internal_staff_password_reset('owner', 'pw_reseller') ->> 'name') = 'PW Reseller', 'pw reset: owner resets a reseller');
select tests.ok((public.internal_staff_password_reset('owner', 'pw_super') ->> 'name') = 'PW Super', 'pw reset: owner resets a super admin');
select tests.ok((select count(*) from public.audit_logs where action = 'staff_password_reset' and target_id = 'pw_reseller' and actor_id = 'owner') = 1, 'pw reset: audited (without the password)');

-- Owner's bug list (28 Dec 2026, item 5): a staff account created through "Create staff ID" has no
-- Clerk account, only a Supabase Auth one (auth_user_id) -- the reset Edge Function needs that back
-- to know which system to reset the password in, instead of always assuming Clerk.
insert into public.profiles (id, username, display_name, role, auth_user_id)
  values ('su_pwtest', 'su_pwtest', 'SU PW Test', 'SUPER_ADMIN', gen_random_uuid());
select tests.ok((public.internal_staff_password_reset('owner', 'su_pwtest') ->> 'auth_user_id')
  = (select auth_user_id::text from public.profiles where id = 'su_pwtest'), 'pw reset: returns the Supabase Auth id for a staff-ID account');
select tests.ok((public.internal_staff_password_reset('owner', 'pw_reseller') -> 'auth_user_id') = 'null'::jsonb, 'pw reset: a Clerk-only account has no auth_user_id');

---------------------------------------------------------------------------------------
-- Sign in with ID: server only, never staff, never says whether an ID exists to clients
---------------------------------------------------------------------------------------
select tests.ok(not has_function_privilege('anon', 'public.internal_id_sign_in_lookup(bigint)', 'execute'), 'id sign-in: signed-out visitors cannot call the lookup');
select tests.ok(not has_function_privilege('authenticated', 'public.internal_id_sign_in_lookup(bigint)', 'execute'), 'id sign-in: signed-in users cannot call the lookup');
select tests.ok((public.internal_id_sign_in_lookup((select user_number from public.profiles where id = 'pw_user')) ->> 'user_id') = 'pw_user', 'id sign-in: an ordinary user is found by ID');
-- Promoted staff (owner/admin/agency owner's doing) keep ID sign-in until they confirm their own
-- two-step verification (20261218040000) -- pw_reseller has none set up yet, so still gets through.
select tests.ok((public.internal_id_sign_in_lookup((select user_number from public.profiles where id = 'pw_reseller')) ->> 'ok')::boolean = true, 'id sign-in: a reseller with no two-step set up yet can still sign in with ID');
insert into public.profiles (id, username, display_name) values ('pw_reseller_2fa', 'pw_reseller_2fa', 'PW Reseller 2FA');
insert into public.resellers (user_id, whatsapp) values ('pw_reseller_2fa', '923001234569');
insert into public.staff_totp (user_id, secret, confirmed_at) values ('pw_reseller_2fa', decode('00', 'hex'), now());
select tests.ok((public.internal_id_sign_in_lookup((select user_number from public.profiles where id = 'pw_reseller_2fa')) ->> 'reason') = 'staff', 'id sign-in: a reseller who has set up two-step is refused (staff page only)');
select tests.ok((public.internal_id_sign_in_lookup((select user_number from public.profiles where id = 'pw_super')) ->> 'reason') = 'staff', 'id sign-in: OWNER_ADMIN/SUPER_ADMIN are refused immediately, two-step or not (staff ID is handed over with a password already)');
select tests.ok((public.internal_id_sign_in_lookup(-1) ->> 'ok')::boolean = false, 'id sign-in: an unknown ID is refused');

---------------------------------------------------------------------------------------
-- Wealth and host levels: own data only, curve from platform_settings.levels
---------------------------------------------------------------------------------------
select tests.ok((private.level_on_curve(0, '{"base":50,"exp":2.5,"max":50}') ->> 'level')::int = 1, 'levels: nothing spent = Lv 1');
select tests.ok((private.level_on_curve(50, '{"base":50,"exp":2.5,"max":50}') ->> 'level')::int = 2, 'levels: 50 diamonds = Lv 2');
select tests.ok((private.level_on_curve(282, '{"base":50,"exp":2.5,"max":50}') ->> 'level')::int = 2, 'levels: just below the Lv 3 target stays Lv 2');
select tests.ok((private.level_on_curve(283, '{"base":50,"exp":2.5,"max":50}') ->> 'next')::bigint = 779, 'levels: at Lv 3 the next target is 50 × 3^2.5 = 779');
select tests.ok((private.level_on_curve(999999999, '{"base":50,"exp":2.5,"max":50}') ->> 'next') is null, 'levels: top level has no next target');
select tests.ok(jsonb_array_length(private.level_on_curve(0, '{"base":50,"exp":2.5,"max":50}') -> 'targets') = 50, 'levels: every level has a target');
select tests.ok((private.level_on_curve(0, '{"base":50,"exp":2.5,"max":50}') -> 'targets' ->> 2)::bigint = 283, 'levels: Lv 3 target is 283');
select set_config('request.jwt.claims', '{"sub":"pw_user"}', false);
set role authenticated;
select tests.ok((public.my_levels() -> 'wealth' ->> 'level')::int >= 1, 'levels: a signed-in user reads their own levels');
reset role;
select tests.ok(not has_function_privilege('anon', 'public.my_levels()', 'execute'), 'levels: signed-out visitors cannot call it');
select tests.ok(jsonb_array_length((select value -> 'wealth' from public.platform_settings where key = 'level_privileges')) >= 1, 'levels: privileges are set up for the level pages');
select tests.ok(private.level_number(283, '{"base":50,"exp":2.5,"max":50}') = 3, 'levels: level_number matches level_on_curve');
select tests.ok((public.levels_of(array[public.requesting_user_id()]) -> public.requesting_user_id() ->> 'wealth')::int >= 1, 'levels: badge levels for chat senders');
select tests.ok(not has_function_privilege('anon', 'public.levels_of(text[])', 'execute'), 'levels: signed-out visitors cannot read badge levels');
select tests.fails($$select public.levels_of(array(select g::text from generate_series(1, 101) g))$$, '%too_many_users%', 'levels: at most 100 people per call');

---------------------------------------------------------------------------------------
-- Referrals: once per new account, never your own code, only your own list
---------------------------------------------------------------------------------------
reset role;
insert into public.profiles (id, user_number, display_name) values ('ref_inviter', 87000001, 'Inviter'), ('ref_new', 87000002, 'Newcomer'), ('ref_old', 87000003, 'Old timer');
update public.profiles set created_at = now() - interval '30 days' where id = 'ref_old';
select set_config('request.jwt.claims', '{"sub":"ref_new"}', false);
set role authenticated;
select tests.fails($$select public.claim_referral((select user_number from public.profiles where id = 'ref_new'))$$, '%own_code%', 'referrals: not your own code');
select tests.fails($$select public.claim_referral(1)$$, '%invalid_code%', 'referrals: unknown code');
select tests.ok(public.claim_referral((select user_number from public.profiles where id = 'ref_inviter')) ->> 'inviter' = 'Inviter', 'referrals: a new account joins with a friend''s code');
select tests.fails($$select public.claim_referral((select user_number from public.profiles where id = 'ref_inviter'))$$, '%already_referred%', 'referrals: only once');
select tests.fails($$insert into public.referrals (user_id, referrer_id) values ('ref_new', 'ref_old')$$, '%permission denied%', 'referrals: no direct writes');
select set_config('request.jwt.claims', '{"sub":"ref_old"}', false);
select tests.fails($$select public.claim_referral((select user_number from public.profiles where id = 'ref_inviter'))$$, '%too_late%', 'referrals: only within 7 days of signing up');
select tests.ok((select count(*) from public.referrals) = 0, 'referrals: others cannot read someone else''s referrals');
select set_config('request.jwt.claims', '{"sub":"ref_inviter"}', false);
select tests.ok((public.my_referrals() ->> 'count')::int = 1 and public.my_referrals() -> 'people' -> 0 ->> 'display_name' = 'Newcomer', 'referrals: the inviter sees who joined');
reset role;
select tests.ok(not has_function_privilege('anon', 'public.my_referrals()', 'execute'), 'referrals: signed-out visitors cannot read referrals');

---------------------------------------------------------------------------------------
-- Room notice: only the room's host writes it, filtered, max 80 characters
---------------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', json_build_object('sub', (select host_id from public.rooms limit 1))::text, false);
set role authenticated;
select tests.ok(public.set_room_notice('  Welcome, be kind  ') = 'Welcome, be kind', 'room notice: the host sets it (trimmed)');
select tests.fails($$select public.set_room_notice(repeat('x', 81))$$, '%invalid_text%', 'room notice: at most 80 characters');
select tests.ok(public.set_room_notice('') is null, 'room notice: empty clears it');
select set_config('request.jwt.claims', '{"sub":"ref_new"}', false);
select tests.fails($$select public.set_room_notice('hi')$$, '%not_a_host%', 'room notice: only hosts');
select tests.fails($$update public.rooms set notice = 'x'$$, '%permission denied%', 'room notice: no direct writes');
reset role;

---------------------------------------------------------------------------------------
-- Room system lines: joined / muted by / kicked by, written by the server only
---------------------------------------------------------------------------------------
reset role;
insert into public.streams (id, room_id, host_id, title)
  select '00000000-0000-0000-0000-00000000a001', r.id, r.host_id, 'system lines' from public.rooms r limit 1;
update public.rooms set current_stream_id = '00000000-0000-0000-0000-00000000a001'
  where id = (select room_id from public.streams where id = '00000000-0000-0000-0000-00000000a001');
insert into public.viewers (stream_id, user_id) values ('00000000-0000-0000-0000-00000000a001', 'ref_new');
select tests.ok(exists (select 1 from public.messages where kind = 'system' and sender_id = 'ref_new' and body = 'Newcomer joined'), 'system lines: a viewer joining is announced');
update public.viewers set left_at = now() where stream_id = '00000000-0000-0000-0000-00000000a001' and user_id = 'ref_new';
update public.viewers set left_at = null where stream_id = '00000000-0000-0000-0000-00000000a001' and user_id = 'ref_new';
select tests.ok((select count(*) from public.messages where kind = 'system' and sender_id = 'ref_new' and body like '% joined') = 1, 'system lines: rejoining within 5 minutes is not announced again');
insert into public.room_bans (room_id, user_id, kind, created_by)
  select room_id, 'ref_old', 'mute', host_id from public.streams where id = '00000000-0000-0000-0000-00000000a001';
select tests.ok(exists (select 1 from public.messages where kind = 'system' and sender_id = 'ref_old' and body like 'Old timer has been muted by %'), 'system lines: mutes are announced with who did it');
insert into public.room_bans (room_id, user_id, kind, created_by)
  select room_id, 'ref_old', 'kick', host_id from public.streams where id = '00000000-0000-0000-0000-00000000a001';
select tests.ok(exists (select 1 from public.messages where kind = 'system' and sender_id = 'ref_old' and body like 'Old timer has been kicked by %'), 'system lines: kicks are announced with who did it');

---------------------------------------------------------------------------------------
-- PK Setting: own row only, through set_pk_settings; the challenger's length is used
---------------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"sub":"tl_host"}', false);
set role authenticated;
select tests.ok((public.set_pk_settings(300, 'country', false)).duration_seconds = 300, 'pk settings: a host saves their own');
select tests.fails($$select public.set_pk_settings(999, 'any', true)$$, '%invalid_duration%', 'pk settings: only 3, 5 or 10 minutes');
select tests.fails($$insert into public.pk_settings (user_id) values ('tl_rival')$$, '%permission denied%', 'pk settings: no direct writes');
select tests.fails($$update public.pk_settings set recommend = true$$, '%permission denied%', 'pk settings: no direct updates');
select set_config('request.jwt.claims', '{"sub":"ref_new"}', false);
select tests.fails($$select public.set_pk_settings(300, 'any', true)$$, '%not_a_host%', 'pk settings: only hosts');
reset role;
update public.rooms set status = 'live', mode = 'live', current_battle_id = null where host_id in ('tl_host', 'tl_rival');
insert into public.pk_battles (room_a_id, room_b_id, status)
  select a.id, b.id, 'invited' from public.rooms a, public.rooms b where a.host_id = 'tl_host' and b.host_id = 'tl_rival';
select set_config('request.jwt.claims', '{"sub":"tl_rival"}', false);
set role authenticated;
select public.respond_pk_battle((select id from public.pk_battles where status = 'invited' and room_a_id = (select id from public.rooms where host_id = 'tl_host')), true);
reset role;
select tests.ok((select ends_at - started_at = interval '300 seconds' from public.pk_battles
  where status = 'live' and room_a_id = (select id from public.rooms where host_id = 'tl_host')), 'pk settings: the battle lasts the challenger''s chosen time');
delete from public.pk_battles where room_a_id = (select id from public.rooms where host_id = 'tl_host');
update public.rooms set current_battle_id = null where host_id in ('tl_host', 'tl_rival');
-- "Open directly": an invite to that host starts the battle at once.
select set_config('request.jwt.claims', '{"sub":"tl_rival"}', false);
set role authenticated;
select public.set_pk_settings(180, 'any', true, true);
select set_config('request.jwt.claims', '{"sub":"tl_host"}', false);
select tests.ok((public.invite_pk_battle((select id from public.rooms where host_id = 'tl_rival'))).status = 'live', 'pk settings: open directly starts the battle without an accept');
reset role;
select tests.ok((select ends_at - started_at = interval '300 seconds' from public.pk_battles where status = 'live' and room_a_id = (select id from public.rooms where host_id = 'tl_host')), 'pk settings: an opened-directly battle uses the challenger''s time');
delete from public.pk_battles where room_a_id = (select id from public.rooms where host_id = 'tl_host');
update public.rooms set status = 'offline', current_battle_id = null, current_stream_id = null where host_id in ('tl_host', 'tl_rival');
delete from public.pk_settings where user_id in ('tl_host', 'tl_rival');

---------------------------------------------------------------------------------------
-- Withdrawals need a code checked in the last 10 minutes (Clerk `fva` claim)
---------------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"sub":"tl_host","fva":[25,-1]}', false);
set role authenticated;
select tests.fails($$select public.request_withdrawal(1000, '{"type":"easypaisa","account":"03001234567"}')$$, '%', 'withdrawal: request refused without a fresh check');
reset role;
select set_config('request.jwt.claims', '{"sub":"tl_host","fva":[25,-1]}', false);
select tests.fails($$insert into public.withdrawals (host_id, coins, amount_minor, currency, payout_method) values ('tl_host', 1000, 100, 'pkr', '{}')$$,
  '%phone_check_required%', 'withdrawal: the trigger refuses a stale check even for direct inserts');
select set_config('request.jwt.claims', '{"sub":"tl_host","fva":[2,-1]}', false);
insert into public.withdrawals (host_id, coins, amount_minor, currency, payout_method) values ('tl_host', 1000, 100, 'pkr', '{}');
select tests.ok(exists (select 1 from public.withdrawals where host_id = 'tl_host' and coins = 1000 and amount_minor = 100), 'withdrawal: a code checked 2 minutes ago passes');
delete from public.withdrawals where host_id = 'tl_host' and coins = 1000 and amount_minor = 100;
select set_config('request.jwt.claims', '', false);


---------------------------------------------------------------------------------------
-- Invite a viewer to join the live as a guest, by voice or video (mini profile card D)
---------------------------------------------------------------------------------------
reset role;
update public.rooms set status = 'live', mode = 'live', current_battle_id = null where host_id = 'tl_host';
delete from public.room_seats where room_id = (select id from public.rooms where host_id = 'tl_host');
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails(format($$select public.invite_to_seat(%L, 'bob', false)$$, (select id from public.rooms where host_id = 'tl_host')),
  '%forbidden%', 'seat invite: a viewer cannot invite someone onto the host''s live');
reset role;
select set_config('request.jwt.claims', '{"sub":"tl_host"}', false);
set role authenticated;
select public.invite_to_seat((select id from public.rooms where host_id = 'tl_host'), 'bob', false);
reset role;
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.ok(not exists (select 1 from public.seat_invites where user_id = 'bob'), 'seat invite: other people cannot see someone''s invite');
select tests.fails(format($$select public.respond_seat_invite(%L, true)$$, (select id from public.rooms where host_id = 'tl_host')),
  '%no_invite%', 'seat invite: only the invited person can accept');
reset role;
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.ok(exists (select 1 from public.seat_invites where user_id = 'bob'), 'seat invite: the invited person sees it');
select public.respond_seat_invite((select id from public.rooms where host_id = 'tl_host'), true);
reset role;
select tests.ok(exists (select 1 from public.room_seats where user_id = 'bob' and video = false
  and room_id = (select id from public.rooms where host_id = 'tl_host')), 'seat invite: accepting a voice invite seats them with the mic only');
delete from public.room_seats where room_id = (select id from public.rooms where host_id = 'tl_host');
-- An invite older than 2 minutes can't be accepted.
insert into public.seat_invites (room_id, user_id, video, invited_by, created_at)
  values ((select id from public.rooms where host_id = 'tl_host'), 'bob', true, 'tl_host', now() - interval '5 minutes');
select set_config('request.jwt.claims', '{"sub":"bob"}', false);
set role authenticated;
select tests.fails(format($$select public.respond_seat_invite(%L, true)$$, (select id from public.rooms where host_id = 'tl_host')),
  '%no_invite%', 'seat invite: an expired invite cannot be accepted');
reset role;
select tests.ok(not exists (select 1 from public.room_seats where user_id = 'bob' and room_id = (select id from public.rooms where host_id = 'tl_host')), 'seat invite: expired invite seats nobody');
delete from public.seat_invites where room_id = (select id from public.rooms where host_id = 'tl_host');
update public.rooms set status = 'offline' where host_id = 'tl_host';
select set_config('request.jwt.claims', '', false);


---------------------------------------------------------------------------------------
-- Live-room rules: mute and kick last until the live ends, block until the host unblocks
---------------------------------------------------------------------------------------
reset role;
update public.rooms set status = 'live', mode = 'live', current_battle_id = null where host_id = 'tl_host';
delete from public.room_bans where room_id = (select id from public.rooms where host_id = 'tl_host');
select set_config('request.jwt.claims', '{"sub":"tl_host"}', false);
set role authenticated;
select public.room_moderate((select id from public.rooms where host_id = 'tl_host'), 'bob', 'mute', 10);
select public.room_moderate((select id from public.rooms where host_id = 'tl_host'), 'alice', 'kick', 60);
select public.room_moderate((select id from public.rooms where host_id = 'tl_host'), 'carol', 'block');
reset role;
select tests.ok((select count(*) = 3 and bool_and(expires_at is null) from public.room_bans where room_id = (select id from public.rooms where host_id = 'tl_host')),
  'room rules: mute, kick and block have no timer');
update public.rooms set status = 'offline' where host_id = 'tl_host';
select tests.ok(not exists (select 1 from public.room_bans where room_id = (select id from public.rooms where host_id = 'tl_host') and kind in ('mute', 'kick')),
  'room rules: mutes and kicks end when the live ends');
select tests.ok(exists (select 1 from public.room_bans where room_id = (select id from public.rooms where host_id = 'tl_host') and kind = 'block' and user_id = 'carol'),
  'room rules: a block stays after the live ends');
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails(format($$select public.room_moderate(%L, 'carol', 'unblock')$$, (select id from public.rooms where host_id = 'tl_host')),
  '%forbidden%', 'room rules: only the host or a room admin can unblock');
reset role;
select set_config('request.jwt.claims', '{"sub":"tl_host"}', false);
set role authenticated;
select public.room_moderate((select id from public.rooms where host_id = 'tl_host'), 'carol', 'unblock');
reset role;
select tests.ok(not exists (select 1 from public.room_bans where room_id = (select id from public.rooms where host_id = 'tl_host')), 'room rules: the host can unblock');
select set_config('request.jwt.claims', '', false);

---------------------------------------------------------------------------------------
-- Staff two-step verification (Clerk `fva` second value: -1 = no second factor)
---------------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"sub":"owner","fva":[0,-1]}', false);
set role authenticated;
select tests.ok(public.is_platform_admin(), 'two-step: switch off, admin rights work without a second factor');
select tests.fails($$select public.set_staff_two_step(true)$$, '%two_step_required%', 'two-step: cannot switch it on from a session without a second factor');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner","fva":[0,2]}', false);
set role authenticated;
select tests.ok(public.set_staff_two_step(true), 'two-step: an admin who passed a second factor switches it on');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner","fva":[0,-1]}', false);
set role authenticated;
select tests.ok(not public.is_platform_admin(), 'two-step: switch on, no admin rights without a second factor');
select tests.fails($$select public.set_staff_two_step(false)$$, '%forbidden%', 'two-step: a session without a second factor cannot switch it off');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.ok(not public.is_platform_admin(), 'two-step: switch on, a token without fva gets no admin rights');
select tests.ok(not exists (select public.admin_agency_ids()), 'two-step: switch on, no agency access without a second factor');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner","fva":[30,12]}', false);
set role authenticated;
select tests.ok(public.is_platform_admin(), 'two-step: switch on, admin rights with a second factor');
select tests.ok(not public.set_staff_two_step(false), 'two-step: switched back off');
reset role;
select tests.fails($$select public.reseller_send_needs_two_step()$$, '%', 'two-step: the reseller trigger function is not callable directly');
select set_config('request.jwt.claims', '', false);


---------------------------------------------------------------------------------------
-- Staff two-step on our own server (authenticator codes, RFC 6238)
---------------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', false);
select tests.ok(public.totp_code(convert_to('12345678901234567890', 'UTF8'), 1) = '287082', 'totp: RFC 6238 vector at T=59');
select tests.ok(public.totp_code(convert_to('12345678901234567890', 'UTF8'), 37037036) = '081804', 'totp: RFC 6238 vector at T=1111111109');
select tests.ok(public.base32_encode(convert_to('12345678901234567890', 'UTF8')) = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 'totp: base32 key');
select set_config('request.jwt.claims', '{"sub":"owner","sid":"sess_1","fva":[0,-1]}', false);
set role authenticated;
select tests.fails($$select * from public.staff_totp$$, '%permission denied%', 'totp: secrets table is not readable');
select tests.fails($$select * from public.staff_step_ups$$, '%permission denied%', 'totp: step-up table is not readable');
select tests.fails($$select public.staff_totp_check('owner', '000000', true)$$, '%permission denied%', 'totp: the internal check is not callable');
select tests.fails($$select public.totp_code('\x00'::bytea, 1)$$, '%permission denied%', 'totp: code maker is not callable');
select tests.fails($$select public.staff_totp_verify('123456')$$, '%not_started%', 'totp: verify before setup is refused');
select tests.ok((public.staff_totp_begin() ->> 'uri') like 'otpauth://totp/Zynalive:%', 'totp: setup returns an authenticator link');
select tests.ok(not (public.staff_totp_status() ->> 'enabled')::boolean, 'totp: not on until the first code is confirmed');
select tests.ok(not (public.staff_totp_confirm('000000') ->> 'ok')::boolean, 'totp: a wrong first code is refused');
reset role;
select set_config('tests.cur', floor(extract(epoch from now()) / 30)::bigint::text, false);
select set_config('tests.code', public.totp_code(secret, current_setting('tests.cur')::bigint), false) from public.staff_totp where user_id = 'owner';
select set_config('tests.next', public.totp_code(secret, current_setting('tests.cur')::bigint + 1), false) from public.staff_totp where user_id = 'owner';
select tests.ok((select failed_count from public.staff_totp where user_id = 'owner') = 1, 'totp: a wrong code is counted (not rolled back)');
set role authenticated;
select set_config('tests.backup', (public.staff_totp_confirm(current_setting('tests.code')) -> 'codes' ->> 0), false);
select tests.ok(length(current_setting('tests.backup')) = 9, 'totp: confirming returns backup codes');
select tests.ok((public.staff_totp_status() ->> 'enabled')::boolean and (public.staff_totp_status() ->> 'verified')::boolean, 'totp: on, and this session is verified');
select tests.fails($$select public.staff_totp_begin()$$, '%already_on%', 'totp: setup cannot be restarted while on (no silent key swap)');
select tests.ok(not (public.staff_totp_verify(current_setting('tests.code')) ->> 'ok')::boolean, 'totp: a used code cannot be replayed');
select tests.ok(public.set_staff_two_step(true), 'totp: a session verified here can switch staff two-step on');
select tests.ok(public.is_platform_admin(), 'totp: switch on, the verified session keeps admin rights');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner","sid":"sess_2","fva":[0,-1]}', false);
set role authenticated;
select tests.ok(not public.is_platform_admin(), 'totp: switch on, another session of the same account has no admin rights');
select tests.ok(not (public.staff_totp_status() ->> 'verified')::boolean, 'totp: the other session is not verified');
select tests.ok((public.staff_totp_verify(current_setting('tests.next')) ->> 'ok')::boolean, 'totp: the next code verifies the other session');
select tests.ok(public.is_platform_admin(), 'totp: the other session now has admin rights');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner","sid":"sess_3","fva":[0,-1]}', false);
set role authenticated;
select tests.ok((public.staff_totp_verify(current_setting('tests.backup')) ->> 'ok')::boolean, 'totp: a backup code verifies a session');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner","sid":"sess_4","fva":[0,-1]}', false);
set role authenticated;
select tests.ok(not (public.staff_totp_verify(current_setting('tests.backup')) ->> 'ok')::boolean, 'totp: a backup code works only once');
select count(public.staff_totp_verify('111111')) from generate_series(1, 10);
select tests.ok(public.staff_totp_verify(current_setting('tests.next')) ->> 'error' = 'too_many_attempts', 'totp: locked after 10 wrong codes');
select tests.ok(not public.is_platform_admin(), 'totp: still no admin rights while locked');
reset role;
update public.staff_totp set failed_count = 0, failed_since = null where user_id = 'owner';
select set_config('request.jwt.claims', '{"sub":"alice","sid":"sess_a","fva":[0,-1]}', false);
set role authenticated;
select tests.fails($$select public.staff_totp_verify('123456')$$, '%not_started%', 'totp: another user cannot use the owner''s authenticator');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner","sid":"sess_1","fva":[0,-1]}', false);
set role authenticated;
select tests.ok(not public.set_staff_two_step(false), 'totp: switched staff two-step back off');
select tests.ok(not (public.staff_totp_disable('000000') ->> 'ok')::boolean, 'totp: turning off needs a correct code');
reset role;
select set_config('request.jwt.claims', '', false);
delete from public.staff_totp where user_id = 'owner';
delete from public.staff_step_ups where user_id = 'owner';

-- Owner's bug list follow-up, 28 Dec 2026: a Supabase-Auth staff session (su_pwtest, from the
-- password-reset fixture above) must be able to pass two-step the same way a Clerk session does --
-- the old staff_step_up_record()/staff_second_factor_ok() only ever recognized Clerk's `sid` claim.
select set_config('tests.su_auth_uid', (select auth_user_id::text from public.profiles where id = 'su_pwtest'), false);
select set_config('request.jwt.claims',
  jsonb_build_object('sub', current_setting('tests.su_auth_uid'), 'iss', 'https://ref.supabase.co/auth/v1', 'session_id', 'sb_sess_1')::text, false);
set role authenticated;
select tests.ok((public.staff_totp_begin() ->> 'uri') like 'otpauth://totp/Zynalive:%', 'totp (Supabase Auth): setup returns an authenticator link');
reset role;
select set_config('tests.cur', floor(extract(epoch from now()) / 30)::bigint::text, false);
select set_config('tests.code', public.totp_code(secret, current_setting('tests.cur')::bigint), false) from public.staff_totp where user_id = 'su_pwtest';
set role authenticated;
select tests.ok((public.staff_totp_confirm(current_setting('tests.code')) ->> 'ok')::boolean, 'totp (Supabase Auth): a correct code confirms setup');
select tests.ok((public.staff_totp_status() ->> 'verified')::boolean, 'totp (Supabase Auth): this session is verified right after confirming');
reset role;
select set_config('request.jwt.claims',
  jsonb_build_object('sub', current_setting('tests.su_auth_uid'), 'iss', 'https://ref.supabase.co/auth/v1', 'session_id', 'sb_sess_2')::text, false);
set role authenticated;
select tests.ok(not (public.staff_totp_status() ->> 'verified')::boolean, 'totp (Supabase Auth): a different session of the same account is not verified');
reset role;
select set_config('tests.next', public.totp_code(secret, current_setting('tests.cur')::bigint + 1), false) from public.staff_totp where user_id = 'su_pwtest';
select set_config('request.jwt.claims',
  jsonb_build_object('sub', current_setting('tests.su_auth_uid'), 'iss', 'https://ref.supabase.co/auth/v1', 'session_id', 'sb_sess_2')::text, false);
set role authenticated;
select tests.ok((public.staff_totp_verify(current_setting('tests.next')) ->> 'ok')::boolean, 'totp (Supabase Auth): the next code verifies that other session too');
reset role;
delete from public.staff_totp where user_id = 'su_pwtest';
delete from public.staff_step_ups where user_id = 'su_pwtest';
select set_config('request.jwt.claims', '', false);

-- StaffSignIn's "no owner access" portal-role check (31 Dec 2026) used to read `profiles` with the
-- client's own `.from('profiles')`, which 403'd ("permission denied for table profiles" -- no table
-- grant for `authenticated`, same as every other sensitive read, which all go through a security
-- definer RPC instead) and, since the error was never checked, signed the account straight back out
-- -- reproduced live: a correct password bounced "Secure your account first" back to sign-in within
-- about a second. `my_staff_role()` is the fix; confirm it actually works for a Supabase-Auth
-- session, not just as `authenticated` with no session at all.
select set_config('request.jwt.claims',
  jsonb_build_object('sub', current_setting('tests.su_auth_uid'), 'iss', 'https://ref.supabase.co/auth/v1', 'session_id', 'sb_sess_3')::text, false);
set role authenticated;
select tests.ok(public.my_staff_role() = 'SUPER_ADMIN', 'my_staff_role: returns the Supabase-Auth session''s own role');
reset role;
select tests.ok(not has_function_privilege('anon', 'public.my_staff_role()', 'execute'), 'my_staff_role: anon has no execute grant');
select set_config('request.jwt.claims', '', false);


---------------------------------------------------------------------------------------
-- Health checks (5-minute monitoring)
---------------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', false);
insert into public.health_runs (ok, checks) values (true, '[]');
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.ok((select count(*) from public.health_runs) = 0, 'health: a normal user sees no health runs');
select tests.fails($$insert into public.health_runs (ok) values (false)$$, '%permission denied%', 'health: users cannot write health runs');
select tests.fails($$select public.internal_health_snapshot()$$, '%permission denied%', 'health: snapshot is server-only');
select tests.fails($$select public.internal_health_key_ok('x')$$, '%permission denied%', 'health: key check is server-only');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.ok((select count(*) from public.health_runs) >= 1, 'health: the owner can read health runs');
reset role;
select set_config('request.jwt.claims', '', false);
select tests.ok(not public.internal_health_key_ok('short'), 'health: a short or missing key is refused');
select tests.ok(not public.internal_health_key_ok(repeat('a', 40)), 'health: a key is refused when Vault has none');
select tests.ok(public.internal_health_snapshot() ? 'stuck_payments', 'health: snapshot returns the numbers');


-- Security audit
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.internal_security_audit()$$, '%permission denied%', 'audit: server-only');
reset role;
select set_config('request.jwt.claims', '', false);
select tests.ok(public.internal_security_audit()->'tables_without_rls' = '[]'::jsonb, 'audit: every public table has row level security');
select tests.ok(public.internal_security_audit()->'anon_definer_functions' = '[]'::jsonb, 'audit: no unexpected security definer function is open to signed-out users');


-- Console Home tiles (admin_dashboard)
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.admin_dashboard()$$, '%forbidden%', 'dashboard: a normal user cannot read the numbers');
reset role;
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select tests.ok(jsonb_array_length(public.admin_dashboard()->'gift_weeks') = 13, 'dashboard: the owner gets 13 weeks of gifts');
reset role;
select set_config('request.jwt.claims', '', false);


-- Login lockout: 5 failed attempts then blocked until the next midnight PKT (28 Dec 2026)
select tests.ok(private.next_midnight_pkt('2026-12-27 06:59:00+00') = '2026-12-27 19:00:00+00', 'lockout: midnight PKT before it rolls today');
select tests.ok(private.next_midnight_pkt('2026-12-27 19:00:00+00') = '2026-12-28 19:00:00+00', 'lockout: midnight PKT right at the boundary rolls to tomorrow');
select tests.ok(private.next_midnight_pkt('2026-12-31 20:00:00+00') = '2027-01-01 19:00:00+00', 'lockout: midnight PKT crosses a year boundary');

delete from public.login_attempt_block where key = 'test:lockout';
select public.login_attempt_reserve('test:lockout');
select public.login_attempt_reserve('test:lockout');
select public.login_attempt_reserve('test:lockout');
select tests.ok((select row(tries, blocked) from public.login_attempt_reserve('test:lockout')) = row(4, false), 'lockout: the 4th failed attempt is not yet blocked');
select tests.ok((select row(tries, blocked) from public.login_attempt_reserve('test:lockout')) = row(5, true), 'lockout: the 5th failed attempt blocks');
select tests.ok((select blocked_until from public.login_attempt_block where key = 'test:lockout') is not null, 'lockout: blocked_until is set once blocked');
select tests.ok((select blocked from public.login_attempt_reserve('test:lockout')) = true, 'lockout: a 6th attempt stays blocked');
select tests.ok((select tries from public.login_attempt_block where key = 'test:lockout') = 5, 'lockout: tries does not keep climbing once blocked');

delete from public.login_attempt_block where key = 'test:lockout-release';
select public.login_attempt_reserve('test:lockout-release');
select public.login_attempt_reserve('test:lockout-release');
select public.login_attempt_release('test:lockout-release');
select tests.ok((select tries from public.login_attempt_block where key = 'test:lockout-release') = 1, 'lockout: releasing undoes one reservation (a correct password is not a failure)');
-- A real sign-in pattern (reserve, release on success) never blocks, however many times it runs.
select public.login_attempt_reserve('test:lockout-release');
select public.login_attempt_release('test:lockout-release');
select public.login_attempt_reserve('test:lockout-release');
select public.login_attempt_release('test:lockout-release');
select public.login_attempt_reserve('test:lockout-release');
select public.login_attempt_release('test:lockout-release');
select tests.ok((select tries from public.login_attempt_block where key = 'test:lockout-release') = 1, 'lockout: repeated successful logins never accumulate toward the block');

update public.login_attempt_block set blocked_until = now() - interval '1 minute' where key = 'test:lockout';
select tests.ok((select row(tries, blocked) from public.login_attempt_reserve('test:lockout')) = row(1, false), 'lockout: once blocked_until has passed, the next attempt starts a fresh count');
delete from public.login_attempt_block where key in ('test:lockout', 'test:lockout-release');

select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$select public.login_attempt_reserve('x')$$, '%permission denied%', 'lockout: clients cannot call the reserve function directly');
reset role;
select set_config('request.jwt.claims', '', false);

-- Owner's report, 28 Dec 2026: loginLockout.ts calls these through adminClient().rpc(...), which
-- PostgREST only ever resolves in the exposed (public) schema -- so when these lived in `private`
-- every real call silently failed ("Could not find the function public.login_attempt_reserve...",
-- caught and logged, never thrown), and the lockout never engaged for anyone. These SQL tests
-- called `private.login_attempt_reserve` directly and so never caught it. Pin them to `public`.
select tests.ok((select pronamespace::regnamespace::text from pg_proc where proname = 'login_attempt_reserve') = 'public',
  'lockout: login_attempt_reserve lives in public (PostgREST''s only exposed schema), not private');
select tests.ok((select pronamespace::regnamespace::text from pg_proc where proname = 'login_attempt_release') = 'public',
  'lockout: login_attempt_release lives in public (PostgREST''s only exposed schema), not private');


---------------------------------------------------------------------------------------
-- Owner-only money actions (owner's bug list, 28 Dec 2026, item 1): a non-owner admin
-- (SUPER_ADMIN) may not change the withdrawal rate, toggle automatic payouts, add diamonds, or
-- approve a refund -- only deny one, which isn't a money action.
---------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"root"}', false);
set role authenticated;
select tests.fails($$select public.set_platform_setting('withdrawal', '{"pkr_per_coin": 1}')$$, '%forbidden%', 'owner-only: a plain admin cannot set the withdrawal rate');
select tests.fails($$select public.set_platform_setting('payouts', '{"auto": true}')$$, '%forbidden%', 'owner-only: a plain admin cannot turn on automatic payouts');
select tests.fails($$select public.add_reseller_stock(99999999, 10000)$$, '%forbidden%', 'owner-only: a plain admin cannot add reseller stock');
select tests.fails($$select public.add_agency_balance(gen_random_uuid(), 10000)$$, '%forbidden%', 'owner-only: a plain admin cannot top up an agency balance');
select tests.fails($$select public.review_refund(gen_random_uuid(), true)$$, '%forbidden%', 'owner-only: a plain admin cannot approve a refund');
select tests.fails($$select public.review_refund(gen_random_uuid(), false)$$, '%not_found%', 'a plain admin can still deny (it is not a money action) -- fails on the made-up id, not forbidden');
reset role;
select set_config('request.jwt.claims', '', false);


drop schema tests cascade;
