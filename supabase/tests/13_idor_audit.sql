-- IDOR / broken-access-control audit (27 Dec 2026). Each case: two accounts of the same
-- role, one tries the other's data/action, must be refused; the legitimate case must still work.

create schema tests;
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
  if sqlerrm not like p_like then
    raise exception 'TEST FAILED (wrong error "%"): %', sqlerrm, p_msg;
  end if;
end $$;
-- Looks up an agency's id bypassing RLS (same helper pattern as 10_must_pass.sql).
create function tests.agency(p_name text) returns uuid language sql security definer
as $$ select id from public.agencies where name = p_name $$;
grant usage on schema tests to authenticated;
grant execute on all functions in schema tests to authenticated, service_role;

-- Fixtures: two agencies (A, B), each with its own admin and a host.
insert into public.profiles (id, username, display_name, country, role) values
  ('idor_a_admin', 'idor_a_admin', 'A Admin', 'PK', 'USER'),
  ('idor_b_admin', 'idor_b_admin', 'B Admin', 'PK', 'USER'),
  ('idor_b_host', 'idor_b_host', 'B Host', 'PK', 'HOST');
insert into public.hosts (user_id) values ('idor_b_host');
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.create_agency('IDOR Agency A', 'idor_a_admin');
select public.create_agency('IDOR Agency B', 'idor_b_admin');
select public.assign_host_to_agency('idor_b_host', tests.agency('IDOR Agency B'));
reset role;

---------------------------------------------------------------------------------------
-- add_agency_member must not let an agency poach another agency's host/staff
-- (confirmed exploitable before 20261227050000_agency_member_poaching_fix.sql: Agency A's
-- own admin could call this on Agency B's existing host and silently flip their role to
-- AGENCY_MEMBER, with no consent check and no "already elsewhere" check).
---------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"idor_a_admin"}', false);
set role authenticated;
select tests.fails(
  $$select public.add_agency_member(tests.agency('IDOR Agency A'), 'idor_b_host', 'manager')$$,
  '%already_with_another_agency%',
  'Agency A cannot recruit Agency B''s host as its own staff'
);
reset role;
select tests.ok((select role from public.profiles where id = 'idor_b_host') = 'HOST', 'victim role unchanged');
select tests.ok(not exists (select 1 from public.agency_members where user_id = 'idor_b_host'), 'victim not added as staff anywhere');
select tests.ok((select agency_id from public.hosts where user_id = 'idor_b_host') = tests.agency('IDOR Agency B'), 'victim still Agency B''s host');

-- Legitimate case still works: Agency A recruits a brand-new, unaffiliated user.
insert into public.profiles (id, username, display_name, country, role) values
  ('idor_a_recruit', 'idor_a_recruit', 'A Recruit', 'PK', 'USER');
select set_config('request.jwt.claims', '{"sub":"idor_a_admin"}', false);
set role authenticated;
select public.add_agency_member(tests.agency('IDOR Agency A'), 'idor_a_recruit', 'manager');
reset role;
select tests.ok((select role from public.profiles where id = 'idor_a_recruit') = 'AGENCY_MEMBER', 'legitimate recruit still works');

---------------------------------------------------------------------------------------
-- A non-owner 'manager' cannot demote an 'admin'-level member of their own agency
-- (confirmed exploitable before the fix: add_agency_member only checked the *new* role,
-- never the target's current one, so any manager could demote an admin-level peer).
---------------------------------------------------------------------------------------
insert into public.profiles (id, username, display_name, country, role) values
  ('idor_a_mgr', 'idor_a_mgr', 'A Manager', 'PK', 'USER'),
  ('idor_a_admin2', 'idor_a_admin2', 'A Admin 2', 'PK', 'USER');
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.add_agency_member(tests.agency('IDOR Agency A'), 'idor_a_mgr', 'manager');
select public.add_agency_member(tests.agency('IDOR Agency A'), 'idor_a_admin2', 'admin');
reset role;
select set_config('request.jwt.claims', '{"sub":"idor_a_mgr"}', false);
set role authenticated;
select tests.fails(
  $$select public.add_agency_member(tests.agency('IDOR Agency A'), 'idor_a_admin2', 'agent')$$,
  '%forbidden%',
  'a manager cannot demote an admin-level peer in their own agency'
);
reset role;
select tests.ok(
  (select member_role from public.agency_members where agency_id = tests.agency('IDOR Agency A') and user_id = 'idor_a_admin2') = 'admin',
  'admin-level member was not demoted'
);
-- The agency's true owner can still manage its own admin-level members.
select set_config('request.jwt.claims', '{"sub":"idor_a_admin"}', false);
set role authenticated;
select public.add_agency_member(tests.agency('IDOR Agency A'), 'idor_a_admin2', 'agent');
reset role;
select tests.ok(
  (select member_role from public.agency_members where agency_id = tests.agency('IDOR Agency A') and user_id = 'idor_a_admin2') = 'agent',
  'the real owner can still demote their own admin-level member'
);

-- A platform admin is unaffected by the new check (same as before).
insert into public.profiles (id, username, display_name, country, role) values
  ('idor_c_recruit', 'idor_c_recruit', 'C Recruit', 'PK', 'HOST');
insert into public.hosts (user_id) values ('idor_c_recruit');
select set_config('request.jwt.claims', '{"sub":"owner"}', false);
set role authenticated;
select public.assign_host_to_agency('idor_c_recruit', tests.agency('IDOR Agency B'));
select public.add_agency_member(tests.agency('IDOR Agency A'), 'idor_c_recruit', 'manager');
reset role;
select tests.ok((select role from public.profiles where id = 'idor_c_recruit') = 'AGENCY_MEMBER', 'platform admin can still move anyone');

drop schema tests cascade;
