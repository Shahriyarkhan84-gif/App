-- Owner-approved rate update, 2 Jan 2027: per withdrawn diamond, the fee (value_pkr_per_coin -
-- pkr_per_coin) drops from Rs 1.0 to Rs 0.5, and within that fee the agency's rate drops from
-- Rs 0.5 to Rs 0.1 so the owner's rate becomes Rs 0.4. pkr_per_coin (what a host is actually paid,
-- Rs 1.5) is unchanged.
--
-- The new rates themselves (pkr_per_coin, value_pkr_per_coin, agency_pkr_per_coin) were applied
-- directly via set_platform_setting against the live project, the same way as every earlier
-- withdrawal-rate change (see docs/ECONOMY.md "Live rates", and the convention documented in
-- 20261216010000_pk_rates_update.sql) -- not here, so a fresh test/dev database still starts with
-- withdrawals unconfigured (10_must_pass.sql's "rate not set" case).
--
-- This migration only carries the one real code change the new rates need: the owner's share is
-- now always value_pkr_per_coin - pkr_per_coin - agency_pkr_per_coin (flat, whether or not an
-- active agency exists to take the agency slice), instead of "whatever the agency didn't take".
-- Previously a host with no active agency sent the owner the whole fee; now that unclaimed agency
-- slice simply isn't credited to anyone when there's no agency to take it.
--
-- Not touched: coin_packages (what buyers pay for diamonds) -- a separate, much larger pricing
-- decision (tiered bulk-discount curve across ~40 package rows, some store-priced) from this
-- withdrawal-side rate change; left for the owner to specify separately.
-- Already-credited balances/earnings are untouched; this only changes the rate applied going forward.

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
      v_owner_minor := greatest(0, floor(v_base * v_value * 100)::bigint - floor(v_base * v_rate * 100)::bigint
        - floor(v_base * v_agency_rate * 100)::bigint);
    end if;
  end if;

  update public.creator_earnings set balance = balance - p_coins, held = held + p_coins,
    commission_balance = commission_balance - v_comm, updated_at = now()
    where host_id = uid;
  insert into public.withdrawals (host_id, coins, amount_minor, currency, payout_method,
                                  agency_id, agency_amount_minor, owner_amount_minor, commission_coins)
    values (uid, p_coins, floor(p_coins * v_rate * 100)::bigint, 'pkr',
            jsonb_build_object('type', p_payout_method ->> 'type', 'account', v_account),
            v_agency, v_agency_minor, v_owner_minor, v_comm)
    returning * into v_row;
  insert into public.earning_entries (host_id, delta, kind, ref_id) values (uid, -p_coins, 'withdrawal_hold', v_row.id::text);
  return v_row;
end $$;
