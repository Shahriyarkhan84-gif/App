-- In-app host applications (Didit ID + face match): trust boundary, decisions,
-- agency codes, admin review and privacy.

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

insert into public.profiles (id, username) values ('ha_ok', 'ha_ok'), ('ha_review', 'ha_review'), ('ha_bad', 'ha_bad'), ('ha_kid', 'ha_kid'), ('ha_admin', 'ha_admin'), ('ha_typo', 'ha_typo'), ('ha_noage', 'ha_noage'), ('ha_manual', 'ha_manual'), ('ha_nolive', 'ha_nolive'), ('ha_fake', 'ha_fake');
update public.profiles set role = 'OWNER_ADMIN' where id = 'ha_admin';
insert into public.agencies (name, code) values ('Lahore Stars', '4821');

-- Clients can't submit results or write applications directly.
select set_config('request.jwt.claims', '{"sub":"ha_ok"}', false);
set role authenticated;
select tests.fails($$select public.internal_submit_host_application('ha_ok', 'Ayesha Khan', '+923001234567', '4567', '4821', 'Approved', 'Approved', 90, true, true, 25, 'r1', 'r2')$$, '%permission denied%', 'client submits result');
select tests.fails($$insert into public.host_applications (user_id, full_name, phone, cnic_last4, status) values ('ha_ok', 'Ayesha Khan', '+923001234567', '4567', 'approved')$$, '%permission denied%', 'client inserts application');
reset role;

set role service_role;
-- All checks pass → approved, host created, agency linked.
-- Without auto-approval (the default) a fully Didit-approved application waits for the owner.
select tests.ok((public.internal_submit_host_application('ha_manual', 'Manual Person', '+923001112233', '1111', '4821', 'Approved', 'Approved', 90, true, true, 25, 'm1', 'm2') ->> 'status') = 'in_review', 'no auto-approval without the owner setting');
update public.platform_settings set value = value || '{"auto_approve": true}'::jsonb where key = 'host_verification';
select tests.ok((public.internal_submit_host_application('ha_ok', 'Ayesha Khan', '+923001234567', '4567', ' 4821 ', 'Approved', 'Approved', 90, true, true, 25, 'r1', 'r2', 'Approved') ->> 'status') = 'approved', 'clean application approved');
-- Liveness not checked, or failed (a gallery or printed photo) → a person reviews it, even with auto-approval.
select tests.ok((select r ->> 'status' = 'in_review' and (r -> 'reasons') ? 'liveness_not_checked'
  from (select public.internal_submit_host_application('ha_nolive', 'No Live', '+923001112244', '1212', '4821', 'Approved', 'Approved', 90, true, true, 25, 'l1', 'l2') as r) x), 'no liveness result goes to review');
select tests.ok((select r ->> 'status' = 'in_review' and (r -> 'reasons') ? 'liveness_failed'
  from (select public.internal_submit_host_application('ha_fake', 'Fake Photo', '+923001112255', '1313', '4821', 'Approved', 'Approved', 90, true, true, 25, 'l3', 'l4', 'Declined') as r) x), 'failed liveness goes to review');
-- Didit hasn't decided yet → a person reviews it.
select tests.ok((public.internal_submit_host_application('ha_review', 'Bilal Ahmed', '+923111234567', '1111', '4821', 'In Review', 'Approved', 88, true, true, 30, 'r3', 'r4') ->> 'status') = 'in_review', 'Didit in review goes to review');
-- Verified by Didit but typed CNIC/name differ → still approved automatically, mismatch kept as a note.
select tests.ok((select r ->> 'status' = 'approved' and (r -> 'reasons') ? 'cnic_mismatch' and (r -> 'reasons') ? 'name_mismatch'
  from (select public.internal_submit_host_application('ha_typo', 'Typo Person', '+923451234567', '5555', '4821', 'Approved', 'Approved', 80, false, false, 27, 'r17', 'r18', 'Approved') as r) x), 'Didit-verified host auto-approved despite typed mismatch');
-- Age unreadable → review.
select tests.ok((public.internal_submit_host_application('ha_noage', 'No Age', '+923461234567', '6666', '4821', 'Approved', 'Approved', 90, true, true, null, 'r19', 'r20') ->> 'status') = 'in_review', 'unknown age goes to review');
-- Face doesn't match → declined.
select tests.ok((public.internal_submit_host_application('ha_bad', 'Sara Ali', '+923211234567', '2222', '4821', 'Approved', 'Declined', 12, true, true, 22, 'r5', 'r6') ->> 'status') = 'declined', 'face mismatch declined');
-- Under 18 → declined.
select tests.ok((public.internal_submit_host_application('ha_kid', 'Young One', '+923331234567', '3333', '4821', 'Approved', 'Approved', 90, true, true, 16, 'r7', 'r8') ->> 'status') = 'declined', 'minor declined');
select tests.fails($$select public.internal_submit_host_application('ha_bad', 'Sara Ali', '+923211234567', '2222', '0999', 'Approved', 'Approved', 90, true, true, 22, 'r9', 'r10')$$, '%invalid_agency_code%', 'unknown agency code');
select tests.fails($$select public.internal_submit_host_application('ha_ok', 'Ayesha Khan', '+923001234567', '4567', '4821', 'Approved', 'Approved', 90, true, true, 25, 'r11', 'r12')$$, '%already_verified%', 'no re-application once approved');
select tests.fails($$select public.internal_submit_host_application('ha_bad', 'Sara Ali', '+923211234567', '2222', null, 'Approved', 'Approved', 90, true, true, 22, 'r15', 'r16')$$, '%agency_code_required%', 'agency code required');
select tests.fails($$select public.internal_submit_host_application('ha_bad', 'Sara Ali', '0321', '2222', '4821', 'Approved', 'Approved', 90, true, true, 22, 'r13', 'r14')$$, '%host_applications_phone_check%', 'phone format enforced');
reset role;

select tests.ok((select verification_status = 'approved' and agency_id = (select id from public.agencies where code = '4821') from public.hosts where user_id = 'ha_ok'), 'approved host verified and linked to agency');
select tests.ok((select verified_at is not null from public.profiles where id = 'ha_ok'), 'approved user gets Host badge');
select tests.ok((select verification_method from public.hosts where user_id = 'ha_ok') = 'ai', 'Didit auto-approval is tagged ai, not manual (18 Dec 2026)');
select tests.ok((select h.host_code = p.user_number::text from public.hosts h join public.profiles p on p.id = h.user_id where h.user_id = 'ha_ok'), 'verified host keeps their user ID as Host ID');
select tests.ok((select verified_at is not null from public.profiles where id = 'ha_typo'), 'auto-approved user gets Host badge immediately');
-- Fixed 17 Dec 2026: ensure_host used to run unconditionally on submission, before the status was
-- even known, so a declined/in_review applicant got a hosts row (and HOST role) anyway. Now they
-- get neither until approved — only the application record tracks their (pending) status.
select tests.ok((select status from public.host_applications where user_id = 'ha_review') = 'in_review', 'review host pending');
select tests.ok(not exists (select 1 from public.hosts where user_id = 'ha_review'), 'in_review grants no host row yet');
select tests.ok((select status from public.host_applications where user_id = 'ha_bad') = 'declined', 'declined host');
select tests.ok(not exists (select 1 from public.hosts where user_id = 'ha_bad'), 'declined grants no host row');

-- Users see only their own applications; they can't review.
select set_config('request.jwt.claims', '{"sub":"ha_review"}', false);
set role authenticated;
select tests.ok((select count(*) from public.host_applications) = 1, 'own application only');
select tests.fails($$select public.review_host_application((select id from public.host_applications limit 1), true)$$, '%forbidden%', 'user reviews own application');
reset role;

-- Admin approves the one in review.
select set_config('request.jwt.claims', '{"sub":"ha_admin"}', false);
set role authenticated;
select tests.ok((select count(*) from public.host_applications where status = 'in_review') = 5, 'admin sees review queue (incl. the manual-review and liveness ones)');
select public.review_host_application((select id from public.host_applications where user_id = 'ha_review'), true, 'Card photo checked by hand');
select tests.fails($$select public.review_host_application((select id from public.host_applications where user_id = 'ha_review'), false)$$, '%already_reviewed%', 'no double review');
reset role;
select tests.ok((select verification_status from public.hosts where user_id = 'ha_review') = 'approved', 'admin approval applied');
select tests.ok((select verified_at is not null from public.profiles where id = 'ha_review'), 'admin approval gives Host badge');
select tests.ok((select verification_method from public.hosts where user_id = 'ha_review') = 'manual', 'a human review (reviewed_by set) is tagged manual, not ai');

-- The same CNIC on a second account never auto-approves.
set role service_role;
insert into public.profiles (id, username) values ('ha_twin1', 'ha_twin1'), ('ha_twin2', 'ha_twin2');
select tests.ok((public.internal_submit_host_application('ha_twin1', 'Twin One', '+923001119999', '9999', '4821', 'Approved', 'Approved', 90, true, true, 30, 't1', 't2', 'Approved', 'hash-1') ->> 'status') = 'approved', 'first account with a CNIC is approved');
select tests.ok((select r ->> 'status' = 'in_review' and (r -> 'reasons') ? 'cnic_reused'
  from (select public.internal_submit_host_application('ha_twin2', 'Twin Two', '+923001118888', '9999', '4821', 'Approved', 'Approved', 90, true, true, 30, 't3', 't4', 'Approved', 'hash-1') as r) x), 'a second account with the same CNIC goes to review');
reset role;

-- Account deletion removes applications.
set role service_role;
select public.internal_delete_account('ha_bad');
reset role;
select tests.ok((select count(*) from public.host_applications where user_id = 'ha_bad') = 0, 'deletion removes applications');

drop schema tests cascade;
