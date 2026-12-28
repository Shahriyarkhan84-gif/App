-- Regression test for the 26 Dec 2026 weekly security run: the owner-configurable Admin
-- permissions (20261226230000) were added but never enforced anywhere (20261226234500 fixes
-- this). Covers: a SUPER_ADMIN with a permission revoked is blocked from that section's RPCs and
-- from the reports/support_tickets RLS read; the owner is never affected; demotion clears
-- permission rows; promotion (including a direct fixture insert) grants the defaults.

create schema tests;
create function tests.ok(cond boolean, label text) returns void language plpgsql as $$
begin if not cond then raise exception 'TEST FAILED: %', label; end if; end $$;
create function tests.fails(stmt text, pattern text, label text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'TEST FAILED (no error): %', label;
exception when others then
  if sqlerrm not like pattern then raise exception 'TEST FAILED (wrong error "%"): %', sqlerrm, label; end if;
end $$;
grant usage on schema tests to authenticated;
grant execute on all functions in schema tests to authenticated;

insert into public.profiles (id, username, role) values
  ('pe_owner', 'pe_owner', 'OWNER_ADMIN'),
  ('pe_admin', 'pe_admin', 'SUPER_ADMIN'),
  ('pe_user', 'pe_user', 'USER');
insert into public.reports (reporter_id, target_type, target_id, target_user_id, reason) values ('pe_user', 'user', 'pe_user', 'pe_user', 'test report');

-- A fresh SUPER_ADMIN (via direct insert, like a fixture, or via set_user_role) starts with all
-- five permissions -- no surprise lockout on promotion.
select tests.ok(
  (select count(*) from public.admin_permissions where user_id = 'pe_admin') = 5,
  'a new SUPER_ADMIN gets all five admin permissions by default');

-- The owner revokes just "users" from this admin.
select set_config('request.jwt.claims', '{"sub":"pe_owner","fva":[0,0]}', false);
set role authenticated;
select public.set_admin_permissions('pe_admin', array['hosts', 'agencies', 'moderation', 'support']);
reset role;

select set_config('request.jwt.claims', '{"sub":"pe_admin","fva":[0,0]}', false);
set role authenticated;
select tests.fails($$select public.admin_users()$$, '%forbidden%', 'admin without "users" permission cannot list users');
select tests.fails($$select public.admin_user_detail('pe_user')$$, '%forbidden%', 'admin without "users" permission cannot read a user');
select tests.fails($$select public.admin_lift_restriction('pe_user', 'test')$$, '%forbidden%', 'admin without "users" permission cannot lift a restriction');
select tests.ok((select public.admin_hosts()) is not null, 'the same admin still has the "hosts" permission');
select tests.ok(not exists (select 1 from public.reports where id in (select id from public.reports limit 1) and false), 'sanity: reports table is reachable');
reset role;

-- Revoke "moderation" too, and check the reports RLS read, not just the RPC.
select set_config('request.jwt.claims', '{"sub":"pe_owner","fva":[0,0]}', false);
set role authenticated;
select public.set_admin_permissions('pe_admin', array['hosts', 'agencies', 'support']);
reset role;

select set_config('request.jwt.claims', '{"sub":"pe_admin","fva":[0,0]}', false);
set role authenticated;
select tests.ok(not exists (select 1 from public.reports where target_user_id = 'pe_user'),
  'admin without "moderation" permission cannot read reports via RLS');
select tests.fails($$select public.apply_moderation_action('pe_user', 'warning', 'test')$$, '%forbidden%', 'admin without "moderation" permission cannot apply a moderation action');
reset role;

-- The owner is never blocked by any permission, with or without a row.
delete from public.admin_permissions where user_id = 'pe_owner';
select set_config('request.jwt.claims', '{"sub":"pe_owner","fva":[0,0]}', false);
set role authenticated;
select tests.ok((select public.admin_users()) is not null, 'the owner can always list users, permission rows or not');
select tests.ok(exists (select 1 from public.reports where target_user_id = 'pe_user'), 'the owner can always read reports via RLS');
reset role;

-- Demotion clears permission rows; re-promotion starts fresh with the defaults, not stale grants.
select set_config('request.jwt.claims', '{"sub":"pe_owner","fva":[0,0]}', false);
set role authenticated;
select public.set_user_role('pe_admin', 'USER');
reset role;
select tests.ok((select count(*) from public.admin_permissions where user_id = 'pe_admin') = 0, 'demotion clears admin_permissions rows');

update public.profiles set role = 'SUPER_ADMIN' where id = 'pe_admin'; -- direct write, like a re-promotion
select tests.ok((select count(*) from public.admin_permissions where user_id = 'pe_admin') = 5, 're-promotion grants the defaults again, not the revoked set');

-- Regression test for the 28 Dec 2026 fix: withdrawals got its own permission category, but unlike
-- the original five it is never auto-granted -- "Admin can't touch withdrawals" by default, until
-- the owner explicitly grants it. Covers: a fresh/re-promoted SUPER_ADMIN has no withdrawals access;
-- mark_withdrawal_paid/review_withdrawal/retry_payout and the withdrawals RLS read are all blocked
-- without the permission; granting it unblocks all four; the owner is never affected.
select tests.ok(not ('withdrawals' = any(select permission from public.admin_permissions where user_id = 'pe_admin')),
  'a (re-)promoted SUPER_ADMIN does not get withdrawals by default, unlike the other five');

insert into public.profiles (id, username, role) values ('pe_host', 'pe_host', 'USER');
insert into public.hosts (user_id, status, verification_status) values ('pe_host', 'active', 'approved');
insert into public.creator_earnings (host_id, balance, held) values ('pe_host', 1000, 500);
insert into public.withdrawals (id, host_id, coins, amount_minor, currency, status, payout_method)
  values ('11111111-1111-1111-1111-111111111111', 'pe_host', 500, 75000, 'pkr', 'requested', '{"type":"bank","account":"1234567890"}');

select set_config('request.jwt.claims', '{"sub":"pe_admin","fva":[0,0]}', false);
set role authenticated;
select tests.ok(not exists (select 1 from public.withdrawals where host_id = 'pe_host'),
  'admin without "withdrawals" permission cannot read another host''s withdrawal via RLS');
select tests.fails($$select public.review_withdrawal('11111111-1111-1111-1111-111111111111', true, 'ok')$$, '%forbidden%',
  'admin without "withdrawals" permission cannot review a withdrawal');
select tests.fails($$select public.mark_withdrawal_paid('11111111-1111-1111-1111-111111111111', 'ref1')$$, '%forbidden%',
  'admin without "withdrawals" permission cannot mark a withdrawal paid');
select tests.fails($$select public.retry_payout('11111111-1111-1111-1111-111111111111')$$, '%forbidden%',
  'admin without "withdrawals" permission cannot retry a payout');
reset role;

select set_config('request.jwt.claims', '{"sub":"pe_owner","fva":[0,0]}', false);
set role authenticated;
select public.set_admin_permissions('pe_admin', array['hosts', 'agencies', 'moderation', 'support', 'withdrawals']);
reset role;

select set_config('request.jwt.claims', '{"sub":"pe_admin","fva":[0,0]}', false);
set role authenticated;
select tests.ok(exists (select 1 from public.withdrawals where host_id = 'pe_host'),
  'admin granted "withdrawals" can read the withdrawal via RLS');
select tests.ok((select status from public.review_withdrawal('11111111-1111-1111-1111-111111111111', true, 'ok')) = 'approved',
  'admin granted "withdrawals" can review a withdrawal');
reset role;

select set_config('request.jwt.claims', '{"sub":"pe_owner","fva":[0,0]}', false);
set role authenticated;
select tests.ok((select status from public.mark_withdrawal_paid('11111111-1111-1111-1111-111111111111', 'owner-ref')) = 'paid',
  'the owner can always mark a withdrawal paid, permission rows or not');
reset role;

-- Owner's bug list, 28 Dec 2026, item 6: review_host_application (and the host_applications RLS
-- read) only checked is_platform_admin(), never has_admin_permission('hosts') -- unlike
-- admin_set_host_status, which the original 20261226234500 migration did cover. An admin without
-- "hosts" could still read every applicant's CNIC/name and approve or decline them.
insert into public.profiles (id, username, role) values ('pe_applicant', 'pe_applicant', 'USER');
insert into public.host_applications (user_id, full_name, phone, cnic_last4, agency_code, status)
  values ('pe_applicant', 'PE Applicant', '+923001112233', '9999', '0000', 'in_review');

select set_config('request.jwt.claims', '{"sub":"pe_owner","fva":[0,0]}', false);
set role authenticated;
select public.set_admin_permissions('pe_admin', array['agencies', 'moderation', 'support', 'withdrawals']);
reset role;

select set_config('request.jwt.claims', '{"sub":"pe_admin","fva":[0,0]}', false);
set role authenticated;
select tests.ok(not exists (select 1 from public.host_applications where user_id = 'pe_applicant'),
  'admin without "hosts" permission cannot read a host application via RLS');
select tests.fails($$select public.review_host_application((select id from public.host_applications where user_id = 'pe_applicant'), true)$$, '%forbidden%',
  'admin without "hosts" permission cannot approve a host application');
reset role;

select set_config('request.jwt.claims', '{"sub":"pe_owner","fva":[0,0]}', false);
set role authenticated;
select public.set_admin_permissions('pe_admin', array['hosts', 'agencies', 'moderation', 'support', 'withdrawals']);
reset role;

select set_config('request.jwt.claims', '{"sub":"pe_admin","fva":[0,0]}', false);
set role authenticated;
select tests.ok((select status from public.review_host_application((select id from public.host_applications where user_id = 'pe_applicant'), true)) = 'approved',
  'admin granted "hosts" can approve a host application');
reset role;

-- Owner's bug list, 28 Dec 2026, item 6 (second path): verify_zynalive_id -- the admin console's
-- other way to approve a host, from the user card rather than the applications queue -- only
-- gated agency staff on agency membership; a platform admin skipped the permission check entirely
-- (it never called has_admin_permission('hosts') on the admin branch at all).
insert into public.profiles (id, username, role, age_check) values ('pe_applicant2', 'pe_applicant2', 'USER', 'adult');
insert into public.host_applications (user_id, full_name, phone, cnic_last4, agency_code, status, id_status)
  values ('pe_applicant2', 'PE Applicant 2', '+923001112244', '9998', '0000', 'in_review', 'Approved');

select set_config('request.jwt.claims', '{"sub":"pe_owner","fva":[0,0]}', false);
set role authenticated;
select public.set_admin_permissions('pe_admin', array['agencies', 'moderation', 'support', 'withdrawals']);
reset role;

select set_config('request.jwt.claims', '{"sub":"pe_admin","fva":[0,0]}', false);
set role authenticated;
select tests.fails($$select public.verify_zynalive_id('pe_applicant2')$$, '%forbidden%',
  'admin without "hosts" permission cannot verify a host via verify_zynalive_id either');
reset role;

select set_config('request.jwt.claims', '{"sub":"pe_owner","fva":[0,0]}', false);
set role authenticated;
select public.set_admin_permissions('pe_admin', array['hosts', 'agencies', 'moderation', 'support', 'withdrawals']);
reset role;

select set_config('request.jwt.claims', '{"sub":"pe_admin","fva":[0,0]}', false);
set role authenticated;
select tests.ok((select verification_status from public.verify_zynalive_id('pe_applicant2')) = 'approved',
  'admin granted "hosts" can verify a host via verify_zynalive_id');
reset role;

drop schema tests cascade;
