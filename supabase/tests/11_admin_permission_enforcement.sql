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
select set_config('request.jwt.claims', '{"sub":"pe_owner"}', false);
set role authenticated;
select public.set_admin_permissions('pe_admin', array['hosts', 'agencies', 'moderation', 'support']);
reset role;

select set_config('request.jwt.claims', '{"sub":"pe_admin"}', false);
set role authenticated;
select tests.fails($$select public.admin_users()$$, '%forbidden%', 'admin without "users" permission cannot list users');
select tests.fails($$select public.admin_user_detail('pe_user')$$, '%forbidden%', 'admin without "users" permission cannot read a user');
select tests.fails($$select public.admin_lift_restriction('pe_user', 'test')$$, '%forbidden%', 'admin without "users" permission cannot lift a restriction');
select tests.ok((select public.admin_hosts()) is not null, 'the same admin still has the "hosts" permission');
select tests.ok(not exists (select 1 from public.reports where id in (select id from public.reports limit 1) and false), 'sanity: reports table is reachable');
reset role;

-- Revoke "moderation" too, and check the reports RLS read, not just the RPC.
select set_config('request.jwt.claims', '{"sub":"pe_owner"}', false);
set role authenticated;
select public.set_admin_permissions('pe_admin', array['hosts', 'agencies', 'support']);
reset role;

select set_config('request.jwt.claims', '{"sub":"pe_admin"}', false);
set role authenticated;
select tests.ok(not exists (select 1 from public.reports where target_user_id = 'pe_user'),
  'admin without "moderation" permission cannot read reports via RLS');
select tests.fails($$select public.apply_moderation_action('pe_user', 'warning', 'test')$$, '%forbidden%', 'admin without "moderation" permission cannot apply a moderation action');
reset role;

-- The owner is never blocked by any permission, with or without a row.
delete from public.admin_permissions where user_id = 'pe_owner';
select set_config('request.jwt.claims', '{"sub":"pe_owner"}', false);
set role authenticated;
select tests.ok((select public.admin_users()) is not null, 'the owner can always list users, permission rows or not');
select tests.ok(exists (select 1 from public.reports where target_user_id = 'pe_user'), 'the owner can always read reports via RLS');
reset role;

-- Demotion clears permission rows; re-promotion starts fresh with the defaults, not stale grants.
select set_config('request.jwt.claims', '{"sub":"pe_owner"}', false);
set role authenticated;
select public.set_user_role('pe_admin', 'USER');
reset role;
select tests.ok((select count(*) from public.admin_permissions where user_id = 'pe_admin') = 0, 'demotion clears admin_permissions rows');

update public.profiles set role = 'SUPER_ADMIN' where id = 'pe_admin'; -- direct write, like a re-promotion
select tests.ok((select count(*) from public.admin_permissions where user_id = 'pe_admin') = 5, 're-promotion grants the defaults again, not the revoked set');

drop schema tests cascade;
