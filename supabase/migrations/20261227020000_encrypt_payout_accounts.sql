-- Encrypts host payout bank/mobile-money account numbers at rest (owner, 27 Dec 2026:
-- "production readiness" security pass). Until now `withdrawals.payout_method` stored the real
-- account number in plain jsonb. From here on:
--   * `payout_method ->> 'account'` holds a MASKED value ("••••7890") -- safe to read anywhere
--     the row already is (the admin list, the host's own "download my data" export).
--   * `payout_account_enc` (pgp-encrypted) holds the real account, decryptable only through the
--     two RPCs below.
--   * `payout_account_hmac` is a keyed HMAC of the normalized account, so a new withdrawal can
--     still be matched against a previously-paid account (private.auto_payout_block) without
--     ever decrypting.
-- The encryption key is read from Supabase Vault at call time (secret `payout_encryption_key`),
-- the same pattern 20261210020000_health_checks.sql uses for `health_check_key` -- never stored in
-- a migration or the database itself. Until that secret exists, every function below raises
-- instead of silently falling back to storing plaintext.

-- Supabase installs pgcrypto in the `extensions` schema; 20260924010000_core.sql's bare
-- `create extension if not exists pgcrypto` installed it wherever the search_path pointed first
-- (typically `public`). Every function here runs with search_path = '', so pgcrypto's functions
-- must be schema-qualified -- normalize its location once so `extensions.*` always resolves, on
-- both a fresh database and one that already has it in `public`.
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'extensions') then
    create schema extensions;
  end if;
  if exists (
    select 1 from pg_extension e join pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'pgcrypto' and n.nspname <> 'extensions'
  ) then
    alter extension pgcrypto set schema extensions;
  end if;
end $$;

alter table public.withdrawals
  add column if not exists payout_account_enc bytea,
  add column if not exists payout_account_hmac text;

-- The passphrase for pgp_sym_encrypt/decrypt and the HMAC key for payout_account_hmac. Raises
-- rather than returning null so a caller can't mistake "no key" for "nothing to encrypt".
create or replace function private.payout_encryption_key()
returns text language plpgsql stable security definer set search_path = ''
as $$
declare v text;
begin
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into v using 'payout_encryption_key';
  if v is null or length(v) < 32 then raise exception 'payout_encryption_key is not configured in Vault'; end if;
  return v;
end $$;

create or replace function private.payout_account_encrypt(p_account text)
returns bytea language sql stable security definer set search_path = ''
as $$ select extensions.pgp_sym_encrypt(p_account, private.payout_encryption_key()) $$;

create or replace function private.payout_account_decrypt(p_enc bytea)
returns text language sql stable security definer set search_path = ''
as $$ select extensions.pgp_sym_decrypt(p_enc, private.payout_encryption_key()) $$;

create or replace function private.payout_account_hmac(p_account text)
returns text language sql stable security definer set search_path = ''
as $$ select encode(extensions.hmac(private.payout_account_key(p_account), private.payout_encryption_key(), 'sha256'), 'hex') $$;

-- "03001234567" -> "•••••34567". Never raises (used for display, including on rows that predate
-- encryption and may have an empty account).
create or replace function private.payout_account_mask(p_account text)
returns text language sql immutable set search_path = ''
as $$
  select case
    when coalesce(p_account, '') = '' then ''
    when length(p_account) <= 4 then repeat('•', length(p_account))
    else repeat('•', length(p_account) - 4) || right(p_account, 4)
  end
$$;

-- request_withdrawal() (latest definition: 20261101020000_commission_beans.sql) now stores the
-- real account encrypted + its HMAC, and only the masked form in payout_method. Nothing else about
-- the function changes.
create or replace function public.request_withdrawal(p_coins bigint, p_payout_method jsonb)
returns public.withdrawals language plpgsql security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_cfg jsonb := private.setting('withdrawal');
  v_rate numeric := (v_cfg ->> 'pkr_per_coin')::numeric;
  v_value numeric := coalesce((v_cfg ->> 'value_pkr_per_coin')::numeric, (v_cfg ->> 'pkr_per_coin')::numeric);
  v_agency_rate numeric := coalesce((v_cfg ->> 'agency_pkr_per_coin')::numeric, 0);
  v_hold int := coalesce((v_cfg ->> 'hold_days')::int, 14);
  v_recent bigint;
  v_earn public.creator_earnings;
  v_row public.withdrawals;
  v_account text := p_payout_method ->> 'account';
  v_agency uuid;
  v_comm bigint;   -- commission beans in this withdrawal (no shares, no host checks)
  v_base bigint;   -- gift beans in this withdrawal (shares and host checks apply)
  v_agency_minor bigint := 0;
  v_owner_minor bigint := 0;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
  -- Only verified accounts can cash out (hosts, agency owners and the owner alike).
  if private.host_verification_required('withdraw')
     and not exists (select 1 from public.hosts where user_id = uid and verification_status = 'approved') then
    raise exception 'verification_required';
  end if;
  -- Hosts with no recorded signup country (older accounts) keep the old behaviour.
  if (select signup_country from public.profiles where id = uid) is not null
     and not coalesce((select (features ->> 'withdrawals')::boolean from public.regions where code = private.user_region(uid)), false) then
    raise exception 'withdrawals_unavailable';
  end if;
  if v_rate is null or v_rate <= 0 then raise exception 'withdrawals_not_configured'; end if;
  if p_coins is null or p_coins < (v_cfg ->> 'min_coins')::bigint then raise exception 'below_minimum'; end if;
  if p_payout_method is null or jsonb_typeof(p_payout_method) <> 'object'
     or coalesce(p_payout_method ->> 'type', '') not in ('easypaisa', 'jazzcash', 'bank')
     or v_account is null or char_length(v_account) not between 6 and 34 or v_account !~ '^[A-Za-z0-9 +-]+$'
     or pg_column_size(p_payout_method) > 512 then
    raise exception 'invalid_payout_method';
  end if;

  perform private.fold_tally('earnings', uid, true); -- exact balance before checking it
  select * into v_earn from public.creator_earnings where host_id = uid for update;
  if not found then
    if exists (select 1 from public.hosts where user_id = uid) then raise exception 'insufficient_earnings'; end if;
    raise exception 'not_a_host';
  end if;
  select coalesce(sum(delta), 0) into v_recent from public.earning_entries
    where host_id = uid and kind = 'gift' and created_at > now() - make_interval(days => v_hold);
  if v_earn.balance - v_recent < p_coins then raise exception 'insufficient_earnings'; end if;

  -- Commission beans are spent first; any gift beans need an active host.
  v_comm := least(p_coins, least(v_earn.commission_balance, v_earn.balance));
  v_base := p_coins - v_comm;
  if v_base > 0 then
    if not exists (select 1 from public.hosts where user_id = uid and status = 'active') then raise exception 'not_a_host'; end if;
    -- The host's agency earns its share only while the agency is active and has an owner.
    select a.id into v_agency from public.hosts h join public.agencies a on a.id = h.agency_id
     where h.user_id = uid and a.status = 'active' and a.manager_id is not null;
    if v_agency is not null and v_agency_rate > 0 then v_agency_minor := floor(v_base * v_agency_rate * 100)::bigint; end if;
    if v_value > v_rate and v_cfg ? 'owner_user_id' then
      v_owner_minor := greatest(0, floor(v_base * v_value * 100)::bigint - floor(v_base * v_rate * 100)::bigint - v_agency_minor);
    end if;
  end if;

  update public.creator_earnings set balance = balance - p_coins, held = held + p_coins,
    commission_balance = commission_balance - v_comm, updated_at = now()
    where host_id = uid;
  insert into public.withdrawals (host_id, coins, amount_minor, currency, payout_method, payout_account_enc, payout_account_hmac,
                                  agency_id, agency_amount_minor, owner_amount_minor, commission_coins)
    values (uid, p_coins, floor(p_coins * v_rate * 100)::bigint, 'pkr',
            jsonb_build_object('type', p_payout_method ->> 'type', 'account', private.payout_account_mask(v_account)),
            private.payout_account_encrypt(v_account), private.payout_account_hmac(v_account),
            v_agency, v_agency_minor, v_owner_minor, v_comm)
    returning * into v_row;
  insert into public.earning_entries (host_id, delta, kind, ref_id) values (uid, -p_coins, 'withdrawal_hold', v_row.id::text);
  return v_row;
end $$;

-- auto_payout_block() matched a new request's account against a previously-paid one by comparing
-- payout_method->>'account' values directly. That field is masked now, so the match instead
-- needs the real account's HMAC -- but `new.payout_method` (what the trigger below passes as
-- p_method) is the row the INSERT is about to write, already masked by the time the BEFORE INSERT
-- trigger runs. `new.payout_account_hmac`, computed straight from the real account in
-- request_withdrawal's own VALUES list, is unaffected by that and is what the trigger passes as
-- the new p_account_hmac parameter.
create or replace function private.auto_payout_block(p_host text, p_amount_minor bigint, p_method jsonb, p_account_hmac text)
returns text language plpgsql stable security definer set search_path = ''
as $$
declare cfg jsonb := coalesce(private.setting('payouts'), '{}');
begin
  if not coalesce((cfg ->> 'auto')::boolean, false) or coalesce(cfg ->> 'provider', '') = '' then return 'auto_off'; end if;
  if p_amount_minor > coalesce((cfg ->> 'max_auto_pkr')::numeric, 0) * 100 then return 'over_limit'; end if;
  if p_amount_minor + coalesce((select sum(amount_minor) from public.withdrawals
        where host_id = p_host and auto and status in ('approved', 'sending', 'paid')
          and created_at > now() - interval '24 hours'), 0)
     > coalesce((cfg ->> 'daily_auto_pkr')::numeric, 0) * 100 then
    return 'over_daily_limit';
  end if;
  -- A new payout account is checked by a person once; after one paid withdrawal it's trusted.
  if not exists (select 1 from public.withdrawals where host_id = p_host and status = 'paid'
                   and payout_method ->> 'type' = p_method ->> 'type'
                   and payout_account_hmac = p_account_hmac) then
    return 'new_account';
  end if;
  if exists (select 1 from public.moderation_actions where target_user_id = p_host
               and action = 'account_review' and created_at > now() - interval '30 days') then
    return 'under_review';
  end if;
  if exists (select 1 from public.wallets where user_id = p_host and frozen) then return 'wallet_frozen'; end if;
  return null;
end $$;

-- withdrawal_auto_approve() (20261030040000_auto_payouts.sql) called the 3-argument
-- auto_payout_block(host, amount, method) above replaces; it now needs the row's own
-- payout_account_hmac too.
create or replace function private.withdrawal_auto_approve()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status <> 'requested' or private.auto_payout_block(new.host_id, new.amount_minor, new.payout_method, new.payout_account_hmac) is not null then
    return new;
  end if;
  update public.creator_earnings set held = held - new.coins, updated_at = now() where host_id = new.host_id;
  new.status := 'approved';
  new.auto := true;
  new.review_note := 'Approved automatically';
  perform private.audit('withdrawal_approved', 'withdrawal', new.id::text,
    jsonb_build_object('coins', new.coins, 'auto', true), 'system');
  return new;
end $$;

-- Drop the now-unreachable 3-argument overload so nothing stale lingers.
drop function if exists private.auto_payout_block(text, bigint, jsonb);

-- Backfill: any withdrawal inserted before this migration still has the real account in
-- payout_method and nothing in the new columns. Only runs rows that need it, so it's a no-op once
-- applied once; running it again (e.g. this migration re-applied) touches nothing further.
update public.withdrawals
   set payout_account_enc = private.payout_account_encrypt(payout_method ->> 'account'),
       payout_account_hmac = private.payout_account_hmac(payout_method ->> 'account'),
       payout_method = jsonb_set(payout_method, '{account}', to_jsonb(private.payout_account_mask(payout_method ->> 'account')))
 where payout_account_enc is null
   and coalesce(payout_method ->> 'account', '') <> ''
   and left(payout_method ->> 'account', 1) <> '•';

-- Automated path (payouts-send, service_role only -- no admin action, so no admin-permission
-- check or audit entry; the automated send itself is already audited by internal_payout_result).
create or replace function public.internal_reveal_payout_account(p_withdrawal_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_enc bytea;
begin
  select payout_account_enc into v_enc from public.withdrawals where id = p_withdrawal_id;
  if v_enc is null then return null; end if;
  return private.payout_account_decrypt(v_enc);
end $$;
revoke all on function public.internal_reveal_payout_account(uuid) from public, anon, authenticated;
grant execute on function public.internal_reveal_payout_account(uuid) to service_role;

-- Staff path (Admin console "Reveal account", before sending a payout by hand). Same coarse
-- has_admin_permission('hosts') category review_withdrawal's own siblings use (20261226234500),
-- and every reveal is audited -- this is the one action here that actually exposes the real
-- number, unlike list/approve/reject which only ever see the masked value.
create or replace function public.admin_reveal_payout_account(p_withdrawal_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_enc bytea; v_host text;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('hosts') then raise exception 'forbidden'; end if;
  select payout_account_enc, host_id into v_enc, v_host from public.withdrawals where id = p_withdrawal_id;
  if not found then raise exception 'not_found'; end if;
  perform private.audit('payout_account_revealed', 'withdrawal', p_withdrawal_id::text, jsonb_build_object('host_id', v_host));
  if v_enc is null then return null; end if;
  return private.payout_account_decrypt(v_enc);
end $$;
revoke all on function public.admin_reveal_payout_account(uuid) from public, anon;
grant execute on function public.admin_reveal_payout_account(uuid) to authenticated;
