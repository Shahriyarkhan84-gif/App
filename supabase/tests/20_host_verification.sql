-- Host identity verification (Didit): trust boundary, gating and idempotency.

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
-- Fixture-only bypass of become_host()'s own gate (tested explicitly below) — hana here plays an
-- existing host going through the Didit flow, not a fresh become_host() call.
create function tests.ensure_host(p_user text) returns void language sql security definer
as $$ select private.ensure_host(p_user) $$;
grant execute on function tests.ensure_host(text) to authenticated, service_role;

insert into public.profiles (id, username) values ('hana', 'hana'), ('ivan', 'ivan'), ('zack', 'zack');

-- become_host() (17 Dec 2026): ID verification now gates becoming a host at all, not just going
-- live, unless grandfathered or turned off. zack has no application and isn't grandfathered.
select set_config('request.jwt.claims', '{"sub":"zack"}', false);
set role authenticated;
select tests.fails($$select public.become_host()$$, '%verification_required%', 'brand-new host needs an approved application first');
reset role;
-- A grandfathered host (migrated before 17 Dec 2026) is exempt from this gate and from go_live()'s.
select tests.ensure_host('zack');
update public.hosts set grandfathered = true where user_id = 'zack';
update public.rooms set cover_url = 'https://cdn.test/covers/zack/c.jpg' where host_id = 'zack';
select set_config('request.jwt.claims', '{"sub":"zack"}', false);
set role authenticated;
select public.go_live('Grandfathered', 'chat');
reset role;
select tests.ok((select status from public.rooms where host_id = 'zack') = 'live', 'grandfathered host streams unverified');

select tests.ensure_host('hana');
select tests.ok((select verification_status from public.hosts where user_id = 'hana') = 'unverified', 'new host is unverified');
select set_config('request.jwt.claims', '{"sub":"hana"}', false);
set role authenticated;
-- Unverified hosts can't go live or withdraw.
select tests.fails($$select public.go_live('x', 'chat')$$, '%verification_required%', 'unverified host goes live');
select tests.fails($$select public.request_withdrawal(1000, '{"type":"bank"}')$$, '%verification_required%', 'unverified host withdraws');
-- Clients can't mark themselves verified.
select tests.fails($$update public.hosts set verification_status = 'approved' where user_id = 'hana'$$, '%permission denied%', 'client sets own status');
select tests.fails($$select public.internal_start_host_verification('hana', 'ses_x')$$, '%permission denied%', 'client starts session record');
select tests.fails($$select public.internal_apply_host_verification('ses_x', 'Approved', '{}')$$, '%permission denied%', 'client applies Approved');
select tests.fails($$insert into public.host_verifications (user_id, session_id, status) values ('hana', 'ses_fake', 'approved')$$, '%permission denied%', 'client inserts verification');
select tests.fails($$update public.profiles set verified_at = now() where id = 'hana'$$, '%permission denied%', 'client marks own profile verified');
reset role;
select tests.ok((select verified_at is null from public.profiles where id = 'hana'), 'new host is not a verified user');

-- Non-hosts can't start verification.
set role service_role;
select tests.fails($$select public.internal_start_host_verification('ivan', 'ses_ivan')$$, '%not_a_host%', 'non-host verification');

-- Session 1: in review, then declined.
-- A Didit session needs an agency-linked host application first.
select tests.fails($$select public.internal_start_host_verification('hana', 'ses_0')$$, '%application_required%', 'didit session without an agency application');
reset role;
insert into public.agencies (id, name) values ('00000000-0000-0000-0000-0000000000a1', 'Verify Agency');
insert into public.host_applications (user_id, full_name, phone, cnic_last4, agency_code, agency_id, status)
  values ('hana', 'Hana Test', '+923001234567', '1234', 'X', '00000000-0000-0000-0000-0000000000a1', 'approved');
set role service_role;
select public.internal_start_host_verification('hana', 'ses_1');
select tests.ok((select verification_status from public.hosts where user_id = 'hana') = 'pending', 'pending after start');
select public.internal_apply_host_verification('ses_1', 'In Review', '{"document_type":"Identity Card"}');
select tests.ok((select verification_status from public.hosts where user_id = 'hana') = 'in_review', 'in review');
select public.internal_apply_host_verification('ses_1', 'Declined', '{}');
select tests.ok((select verification_status from public.hosts where user_id = 'hana') = 'declined', 'declined');
select tests.ok((select verified_at is null from public.profiles where id = 'hana'), 'declined: no verified badge');

-- Session 2 (retry): approved; a replayed webhook changes nothing.
select public.internal_start_host_verification('hana', 'ses_2');
select public.internal_apply_host_verification('ses_2', 'Approved', '{}');
select tests.ok(not (public.internal_apply_host_verification('ses_2', 'Approved', '{}') ->> 'changed')::boolean, 'replay is a no-op');
select tests.ok((select verification_status = 'approved' and verified_at is not null from public.hosts where user_id = 'hana'), 'approved');
-- A late "Expired" for the approving session (e.g. the host also finished the in-app form) can't demote them.
select public.internal_apply_host_verification('ses_2', 'Expired', '{}');
select tests.ok((select verification_status = 'approved' and verified_at is not null from public.hosts where user_id = 'hana'), 'late Didit result does not demote an approved host');
select tests.ok((select count(*) from public.notifications where user_id = 'hana' and type = 'verification' and title like 'You%verified%') = 1, 'one approval notification');
select tests.ok((select verified_at is not null from public.profiles where id = 'hana'), 'approval marks the user verified (host badge)');
-- A late webhook for the old session doesn't override the newer approval.
select tests.ok(not (public.internal_apply_host_verification('ses_1', 'Approved', '{}') ->> 'applied_to_host')::boolean, 'stale session ignored');
select tests.fails($$select public.internal_start_host_verification('hana', 'ses_3')$$, '%already_verified%', 'no new session once approved');
select tests.fails($$select public.internal_apply_host_verification('ses_unknown', 'Approved', '{}')$$, '%unknown_session%', 'unknown session');
-- The approving session reversing itself (Didit declines after review) does demote.
select public.internal_apply_host_verification('ses_2', 'Declined', '{}');
select tests.ok((select verification_status from public.hosts where user_id = 'hana') = 'declined', 'approving session can decline');
select public.internal_apply_host_verification('ses_2', 'Approved', '{}');
reset role;

-- Verified hosts can go live; users only see their own verification records.
update public.rooms set cover_url = 'https://cdn.test/covers/hana/c.jpg' where host_id = 'hana';
select set_config('request.jwt.claims', '{"sub":"hana"}', false);
set role authenticated;
select public.go_live('Verified!', 'chat');
select tests.ok((select count(*) from public.host_verifications) = 2, 'own records visible');
reset role;
select set_config('request.jwt.claims', '{"sub":"ivan"}', false);
set role authenticated;
select tests.ok((select count(*) from public.host_verifications) = 0, 'others records hidden');
reset role;

-- Owners can turn the requirement off entirely, including becoming a host at all.
update public.platform_settings set value = '{"required_to_go_live": false, "required_to_withdraw": true, "required_to_become_host": false}' where key = 'host_verification';
select set_config('request.jwt.claims', '{"sub":"ivan"}', false);
set role authenticated;
select public.become_host();
reset role;
update public.rooms set cover_url = 'https://cdn.test/covers/ivan/c.jpg' where host_id = 'ivan';
select set_config('request.jwt.claims', '{"sub":"ivan"}', false);
set role authenticated;
select public.go_live('No KYC needed', 'chat');
reset role;
update public.platform_settings set value = '{"required_to_go_live": true, "required_to_withdraw": true}' where key = 'host_verification';

-- verify_zynalive_id() (18 Dec 2026): staff one-click manual verification, bypassing Didit entirely.
insert into public.profiles (id, username, age_check) values ('agency_boss', 'agency_boss', 'adult'), ('other_boss', 'other_boss', 'adult'),
  ('maria', 'maria', 'adult'), ('omar', 'omar', 'adult'), ('nadia', 'nadia', 'adult'), ('verifier_owner', 'verifier_owner', 'adult');
update public.profiles set role = 'OWNER_ADMIN' where id = 'verifier_owner';
insert into public.agencies (id, name, manager_id, code) values
  ('00000000-0000-0000-0000-0000000000a2', 'Boss Agency', 'agency_boss', '9191'),
  ('00000000-0000-0000-0000-0000000000a3', 'Other Agency', 'other_boss', '9292');
-- id_status 'Approved': the owner's bug list (28 Dec 2026, item 2) now requires a real ID check
-- before this manual-verify path accepts anyone, closing the gap where an agency could "verify"
-- someone with no ID check at all.
insert into public.host_applications (user_id, full_name, phone, cnic_last4, agency_code, agency_id, status, id_status) values
  ('maria', 'Maria Test', '+923009998888', '4321', '9191', '00000000-0000-0000-0000-0000000000a2', 'in_review', 'Approved'),
  ('omar', 'Omar Test', '+923001112222', '5566', '9191', '00000000-0000-0000-0000-0000000000a2', 'in_review', 'Approved');

-- A plain user (no admin, no agency) can't manually verify anyone.
select set_config('request.jwt.claims', '{"sub":"ivan"}', false);
set role authenticated;
select tests.fails($$select public.verify_zynalive_id('maria', null)$$, '%forbidden%', 'non-admin/non-agency cannot manually verify');
reset role;

-- An agency's own manager can verify an applicant tied to their agency's code.
select set_config('request.jwt.claims', '{"sub":"agency_boss"}', false);
set role authenticated;
select public.verify_zynalive_id('maria', 'Met in person at the agency office');
reset role;
select tests.ok((select verification_status = 'approved' and verification_method = 'manual' and agency_id = '00000000-0000-0000-0000-0000000000a2'
  from public.hosts where user_id = 'maria'), 'agency owner manually verified their applicant');
select tests.ok((select status = 'approved' and reviewed_by = 'agency_boss' from public.host_applications where user_id = 'maria'
  order by created_at desc limit 1), 'pending application closed out by the manual verify');
select tests.ok((select role from public.profiles where id = 'maria') = 'HOST', 'manual verify grants the HOST role');
select tests.ok((select verified_at is not null from public.profiles where id = 'maria'), 'manual verify unlocks the Host badge (hosts_sync_profile_verified trigger)');
select tests.ok((select count(*) from public.notifications where user_id = 'maria' and type = 'verification') = 1, 'manually verified user is notified');

-- Already verified: a clean error, not a second grant/notification.
select set_config('request.jwt.claims', '{"sub":"agency_boss"}', false);
set role authenticated;
select tests.fails($$select public.verify_zynalive_id('maria', null)$$, '%already_verified%', 'cannot re-verify an already-approved host');
reset role;

-- A different agency's manager can't verify an applicant who used someone else's agency code.
select set_config('request.jwt.claims', '{"sub":"other_boss"}', false);
set role authenticated;
select tests.fails($$select public.verify_zynalive_id('omar', null)$$, '%forbidden%', 'an agency cannot verify another agency''s applicant');
reset role;

-- Fixed 28 Dec 2026 (owner's bug list, item 2): a brand-new user who never applied at all -- no ID
-- check on file -- can no longer be manually verified by anyone, owner included.
select set_config('request.jwt.claims', '{"sub":"verifier_owner"}', false);
set role authenticated;
select tests.fails($$select public.verify_zynalive_id('nadia', null)$$, '%host_id_not_checked%', 'no application on file at all: no ID check to verify against, even for the owner');
reset role;

-- Once nadia's ID has actually been checked (an Approved Didit application on file), the owner's
-- "select user -> click Verify Zynalive ID" flow works as before.
set role service_role;
insert into public.host_applications (user_id, full_name, phone, cnic_last4, agency_code, status, id_status) values
  ('nadia', 'Nadia Test', '+923004445555', '1122', '0000', 'declined', 'Approved');
reset role;
select set_config('request.jwt.claims', '{"sub":"verifier_owner"}', false);
set role authenticated;
select public.verify_zynalive_id('nadia', null);
reset role;
select tests.ok((select verification_status = 'approved' and verification_method = 'manual' from public.hosts where user_id = 'nadia'),
  'owner manually verified a user whose ID was actually checked');
select tests.ok((select role from public.profiles where id = 'nadia') = 'HOST', 'that user is now a host');
select tests.ok((select verified_at is not null from public.profiles where id = 'nadia'), 'manual verify also unlocks the Host badge');

-- An unconfirmed age ('unknown', the default -- nobody ran an age check) is refused too, even with
-- a passed ID check on file.
set role service_role;
insert into public.profiles (id, username) values ('age_unknown_test', 'age_unknown_test');
insert into public.host_applications (user_id, full_name, phone, cnic_last4, agency_code, status, id_status) values
  ('age_unknown_test', 'Age Unknown Test', '+923007778888', '3344', '0000', 'in_review', 'Approved');
reset role;
select set_config('request.jwt.claims', '{"sub":"verifier_owner"}', false);
set role authenticated;
select tests.fails($$select public.verify_zynalive_id('age_unknown_test', null)$$, '%host_age_not_confirmed%', 'age unknown is refused even with a passed ID check, even for the owner');
reset role;

-- A host's *own* agency (hosts.agency_id) decides who may verify them, not a stale/declined
-- application that happens to name another agency's code — fixed 18 Dec 2026, right after shipping.
set role service_role;
insert into public.profiles (id, username, age_check) values ('priya', 'priya', 'adult');
insert into public.hosts (user_id, agency_id, verification_status) values ('priya', '00000000-0000-0000-0000-0000000000a2', 'declined');
insert into public.host_applications (user_id, full_name, phone, cnic_last4, agency_code, agency_id, status, id_status) values
  ('priya', 'Priya Test', '+923005554444', '7788', '9292', '00000000-0000-0000-0000-0000000000a3', 'declined', 'Approved');
reset role;
select set_config('request.jwt.claims', '{"sub":"other_boss"}', false);
set role authenticated;
select tests.fails($$select public.verify_zynalive_id('priya', null)$$, '%forbidden%', 'a stale application naming another agency does not override the host''s own agency');
reset role;
select set_config('request.jwt.claims', '{"sub":"agency_boss"}', false);
set role authenticated;
select public.verify_zynalive_id('priya', null);
reset role;
select tests.ok((select verification_status = 'approved' and agency_id = '00000000-0000-0000-0000-0000000000a2' from public.hosts where user_id = 'priya'),
  'the host''s own agency''s manager could verify them, and they stayed in that agency');

-- A suspended agency can't manually verify anyone, even its own applicants (same as every other
-- agency-scoped action) — a platform admin is unaffected.
set role service_role;
insert into public.profiles (id, username, age_check) values ('suspended_applicant', 'suspended_applicant', 'adult');
insert into public.host_applications (user_id, full_name, phone, cnic_last4, agency_code, agency_id, status, id_status) values
  ('suspended_applicant', 'Suspended Test', '+923006667777', '9900', '9191', '00000000-0000-0000-0000-0000000000a2', 'in_review', 'Approved');
update public.agencies set status = 'suspended' where id = '00000000-0000-0000-0000-0000000000a2';
reset role;
select set_config('request.jwt.claims', '{"sub":"agency_boss"}', false);
set role authenticated;
select tests.fails($$select public.verify_zynalive_id('suspended_applicant', null)$$, '%agency_suspended%', 'a suspended agency cannot manually verify its own applicants');
reset role;
select set_config('request.jwt.claims', '{"sub":"verifier_owner"}', false);
set role authenticated;
select public.verify_zynalive_id('suspended_applicant', null);
reset role;
select tests.ok((select verification_status = 'approved' from public.hosts where user_id = 'suspended_applicant'),
  'a platform admin can still verify even while the applicant''s agency is suspended');
set role service_role;
update public.agencies set status = 'active' where id = '00000000-0000-0000-0000-0000000000a2';
reset role;

-- A minor is never manually verified, by anyone — the same rule Didit auto-decline enforces,
-- which this manual path must not let an agency (or even the owner) bypass.
set role service_role;
insert into public.profiles (id, username, age_check) values ('minor_test', 'minor_test', 'minor');
reset role;
select set_config('request.jwt.claims', '{"sub":"verifier_owner"}', false);
set role authenticated;
select tests.fails($$select public.verify_zynalive_id('minor_test', null)$$, '%under_age%', 'a minor cannot be manually verified, even by the owner');
reset role;

-- omar's application is still in_review (nobody verified it) — clean it up so it doesn't leak
-- into later test files' own counts of the global review queue.
set role service_role;
delete from public.host_applications where user_id in ('omar', 'suspended_applicant', 'nadia', 'age_unknown_test');
reset role;

drop schema tests cascade;
