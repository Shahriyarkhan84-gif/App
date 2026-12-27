-- Payout account encryption (owner, 27 Dec 2026): the real bank/mobile-money account is never
-- stored in plaintext; only a staff member with the right admin permission, or the payout-sending
-- job itself, can get it back; duplicate-account matching for auto-payouts still works without
-- decrypting anything; and a pre-migration row with a plaintext account gets cleaned up the same
-- way the migration's own backfill does.
do $$ begin
  create schema if not exists tests;
  create or replace function tests.ok(cond boolean, label text) returns void language plpgsql as $f$
  begin if not cond then raise exception 'TEST FAILED: %', label; end if; end $f$;
  create or replace function tests.fails(sql text, expect text, label text) returns void language plpgsql as $f$
  begin
    execute sql;
    raise exception 'TEST FAILED (did not error): %', label;
  exception when others then
    if sqlerrm not like '%' || expect || '%' then raise exception 'TEST FAILED (wrong error "%"): %', sqlerrm, label; end if;
  end $f$;
  grant usage on schema tests to authenticated, anon, service_role;
  grant execute on all functions in schema tests to authenticated, anon, service_role;
end $$;

delete from public.withdrawals where host_id like 'pec_%';
delete from public.admin_permissions where user_id like 'pec_%';
delete from public.creator_earnings where host_id like 'pec_%';
delete from public.hosts where user_id like 'pec_%';
delete from public.profiles where id like 'pec_%';

insert into public.profiles (id, display_name, role) values
  ('pec_owner', 'PEC Owner', 'OWNER_ADMIN'),
  ('pec_admin', 'PEC Admin', 'SUPER_ADMIN'),
  ('pec_host', 'PEC Host', 'USER'),
  ('pec_bystander', 'PEC Bystander', 'USER')
on conflict (id) do nothing;
insert into public.hosts (user_id, status, verification_status) values ('pec_host', 'active', 'approved')
  on conflict (user_id) do update set status = 'active', verification_status = 'approved';
insert into public.creator_earnings (host_id, balance, held) values ('pec_host', 5000, 0)
  on conflict (host_id) do update set balance = 5000, held = 0;

select set_config('request.jwt.claims', '{"sub":"pec_owner"}', false);
set role authenticated;
select public.set_admin_permissions('pec_admin', array['hosts']);
reset role;

select set_config('request.jwt.claims', '{"sub":"pec_host"}', false);
set role authenticated;
select (public.request_withdrawal(1000, '{"type":"easypaisa","account":"03001234567"}')).id as pec_wid \gset
reset role;

-- payout_method.account on the row itself is masked, never the real number.
select tests.ok((select payout_method ->> 'account' from public.withdrawals where id = :'pec_wid') = '•••••••4567',
  'stored payout_method.account is masked');
select tests.ok((select payout_method ->> 'account' from public.withdrawals where id = :'pec_wid') !~ '03001234567',
  'the real account never appears in payout_method');
-- Nothing in the encrypted bytes is the plaintext account, byte for byte.
select tests.ok(position(convert_to('03001234567', 'LATIN1') in
  (select payout_account_enc from public.withdrawals where id = :'pec_wid')) = 0,
  'the real account is not sitting as recognizable bytes in the encrypted column');

-- No client role -- not even the host whose withdrawal it is -- can decrypt directly.
select set_config('request.jwt.claims', '{"sub":"pec_host"}', false);
set role authenticated;
select tests.fails($$select private.payout_account_decrypt('\x00')$$, 'permission denied', 'a host cannot call the decrypt helper directly');
select tests.fails('select public.internal_reveal_payout_account(''' || :'pec_wid' || ''')', 'permission denied', 'a host cannot call the service-role reveal RPC');
reset role;

-- An ADMIN with the 'hosts' permission can reveal the real account, and it's audited.
select set_config('request.jwt.claims', '{"sub":"pec_admin"}', false);
set role authenticated;
select tests.ok(public.admin_reveal_payout_account(:'pec_wid'::uuid) = '03001234567',
  'an authorized admin reveals the real account');
reset role;
select tests.ok(exists (select 1 from public.audit_logs where action = 'payout_account_revealed' and target_id = :'pec_wid'),
  'revealing the account is audited');

-- A plain USER role (not platform admin at all) is refused even with a valid withdrawal id.
select set_config('request.jwt.claims', '{"sub":"pec_bystander"}', false);
set role authenticated;
select tests.fails('select public.admin_reveal_payout_account(''' || :'pec_wid' || '''::uuid)', 'forbidden', 'a non-admin cannot reveal payout accounts');
reset role;

-- The automated payout path (service_role, no admin involved) gets the real account too.
set role service_role;
select tests.ok(public.internal_reveal_payout_account(:'pec_wid'::uuid) = '03001234567',
  'the service-role reveal RPC used by payouts-send gets the real account');
reset role;

-- Repeating the SAME account is still recognized (via the HMAC column) even though the stored
-- jsonb is masked and a different account's mask could share the same last 4 digits.
select set_config('request.jwt.claims', '{"sub":"pec_owner"}', false);
set role authenticated;
select public.set_platform_setting('payouts', '{"auto": true, "provider": "test", "max_auto_pkr": 25000, "daily_auto_pkr": 150000, "max_attempts": 2}');
select public.review_withdrawal(:'pec_wid'::uuid, true);
select public.mark_withdrawal_paid(:'pec_wid'::uuid, 'manual-pec-1');
reset role;
select set_config('request.jwt.claims', '{"sub":"pec_host"}', false);
set role authenticated;
-- Same real account, different cosmetic formatting -- still matches on the normalized HMAC.
select tests.ok((public.request_withdrawal(1000, '{"type":"easypaisa","account":"0300-123-4567"}')).auto,
  'a repeat of the same account (reformatted) is still recognized and auto-approved');
-- A different account that happens to share the same display digits is NOT treated as a repeat.
select tests.ok(not (public.request_withdrawal(1000, '{"type":"easypaisa","account":"03009994567"}')).auto,
  'a different account is never mistaken for a known one just because its masked tail matches');
reset role;

-- The backfill path the migration ran once: a row inserted with only the old-shape plain jsonb
-- (as every withdrawal before this migration had) is brought up to the new shape the same way.
insert into public.withdrawals (host_id, coins, amount_minor, currency, payout_method)
  values ('pec_host', 500, 25000, 'pkr', '{"type":"bank","account":"PK36SCBL0000001123456702"}') returning id as pec_backfill_wid \gset
update public.withdrawals
   set payout_account_enc = private.payout_account_encrypt(payout_method ->> 'account'),
       payout_account_hmac = private.payout_account_hmac(payout_method ->> 'account'),
       payout_method = jsonb_set(payout_method, '{account}', to_jsonb(private.payout_account_mask(payout_method ->> 'account')))
 where host_id = 'pec_host' and payout_account_enc is null
   and coalesce(payout_method ->> 'account', '') <> '' and left(payout_method ->> 'account', 1) <> '•';
select tests.ok((select payout_method ->> 'account' from public.withdrawals where host_id = 'pec_host' and amount_minor = 25000) = '••••••••••••••••••••6702',
  'a backfilled pre-migration row ends up masked the same way a new one does');
set role service_role;
select tests.ok(public.internal_reveal_payout_account(:'pec_backfill_wid'::uuid) = 'PK36SCBL0000001123456702',
  'a backfilled row still decrypts to the exact original account');
reset role;

delete from public.withdrawals where host_id = 'pec_host';
delete from public.admin_permissions where user_id = 'pec_admin';
delete from public.creator_earnings where host_id = 'pec_host';
delete from public.hosts where user_id = 'pec_host';
delete from public.profiles where id in ('pec_owner', 'pec_admin', 'pec_host', 'pec_bystander');
drop schema tests cascade;
