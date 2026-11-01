-- The owner and agency owners withdraw like hosts. When a host's withdrawal is paid, the agency's
-- share (Rs 100 per 100,000 beans) and the owner's share (the rest of the fee, Rs 400) are added to
-- their Earnings as beans at the host rate (Rs 100 = 4,000 beans at Rs 0.025), and they withdraw them
-- from the same Earnings screen with request_withdrawal. Commission beans are kept apart
-- (creator_earnings.commission_balance) so withdrawing them never creates another agency or owner
-- share, and they don't need host verification (the owner chose these people). Earnings no longer
-- require a host row: an agency owner who doesn't host still has earnings and withdrawals.
-- Replaces the hand-recorded agency payouts from 20261101010000 (that table was never used).

alter table public.creator_earnings drop constraint if exists creator_earnings_host_id_fkey;
alter table public.creator_earnings add constraint creator_earnings_host_id_fkey
  foreign key (host_id) references public.profiles(id) on delete cascade;
alter table public.earning_entries drop constraint if exists earning_entries_host_id_fkey;
alter table public.earning_entries add constraint earning_entries_host_id_fkey
  foreign key (host_id) references public.profiles(id) on delete cascade;
alter table public.withdrawals drop constraint if exists withdrawals_host_id_fkey;
alter table public.withdrawals add constraint withdrawals_host_id_fkey
  foreign key (host_id) references public.profiles(id);

alter table public.earning_entries drop constraint if exists earning_entries_kind_check;
alter table public.earning_entries add constraint earning_entries_kind_check
  check (kind in ('gift', 'withdrawal_hold', 'withdrawal_release', 'withdrawal_paid', 'adjustment', 'chargeback_clawback',
                  'agency_commission', 'owner_share'));

alter table public.creator_earnings add column if not exists commission_balance bigint not null default 0;
alter table public.creator_earnings drop constraint if exists creator_earnings_commission_balance_check;
alter table public.creator_earnings add constraint creator_earnings_commission_balance_check check (commission_balance >= 0);

alter table public.withdrawals add column if not exists owner_amount_minor bigint not null default 0;
alter table public.withdrawals add column if not exists commission_coins bigint not null default 0;
alter table public.withdrawals drop constraint if exists withdrawals_owner_amount_check;
alter table public.withdrawals add constraint withdrawals_owner_amount_check check (owner_amount_minor >= 0 and commission_coins >= 0);

-- Who receives the owner's share: the first owner account, unless the owner sets another.
update public.platform_settings s set value = s.value || jsonb_build_object('owner_user_id', o.id)
  from (select id from public.profiles where role in ('OWNER_ADMIN', 'SUPER_ADMIN') and deleted_at is null
        order by created_at limit 1) o
  where s.key = 'withdrawal' and not (s.value ? 'owner_user_id');

drop function if exists public.record_agency_commission_payout(uuid, bigint, text);
drop function if exists public.agency_commission_list();
drop table if exists public.agency_commission_payouts;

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
  -- An unverified host with no commission beans is told to verify first.
  if private.host_verification_required('withdraw')
     and exists (select 1 from public.hosts where user_id = uid and verification_status <> 'approved')
     and coalesce((select commission_balance from public.creator_earnings where host_id = uid), 0) = 0 then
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

  -- Commission beans are spent first; any gift beans need an active, verified host.
  v_comm := least(p_coins, least(v_earn.commission_balance, v_earn.balance));
  v_base := p_coins - v_comm;
  if v_base > 0 then
    if not exists (select 1 from public.hosts where user_id = uid and status = 'active') then raise exception 'not_a_host'; end if;
    if private.host_verification_required('withdraw')
       and (select verification_status from public.hosts where user_id = uid) <> 'approved' then
      raise exception 'verification_required';
    end if;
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
  insert into public.withdrawals (host_id, coins, amount_minor, currency, payout_method,
                                  agency_id, agency_amount_minor, owner_amount_minor, commission_coins)
    values (uid, p_coins, floor(p_coins * v_rate * 100)::bigint, 'pkr',
            jsonb_build_object('type', p_payout_method ->> 'type', 'account', v_account),
            v_agency, v_agency_minor, v_owner_minor, v_comm)
    returning * into v_row;
  insert into public.earning_entries (host_id, delta, kind, ref_id) values (uid, -p_coins, 'withdrawal_hold', v_row.id::text);
  return v_row;
end $$;

-- A rejected withdrawal returns its commission beans as commission beans.
create or replace function public.review_withdrawal(p_withdrawal_id uuid, p_approve boolean, p_note text default null)
returns public.withdrawals language plpgsql security definer set search_path = ''
as $$
declare v public.withdrawals; v_was text;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  select * into v from public.withdrawals where id = p_withdrawal_id
    and (status = 'requested' or (status = 'approved' and not auto and payout_attempts = 0 and not p_approve)) for update;
  if not found then raise exception 'not_found'; end if;
  v_was := v.status;
  perform 1 from public.creator_earnings where host_id = v.host_id for update;
  if p_approve then
    update public.creator_earnings set held = held - v.coins, updated_at = now() where host_id = v.host_id;
  elsif v_was = 'requested' then
    update public.creator_earnings set held = held - v.coins, balance = balance + v.coins,
      commission_balance = commission_balance + v.commission_coins, updated_at = now()
      where host_id = v.host_id;
    insert into public.earning_entries (host_id, delta, kind, ref_id) values (v.host_id, v.coins, 'withdrawal_release', v.id::text);
  else
    -- Already approved (coins left "held"): the failed payout's coins return to the balance.
    update public.creator_earnings set balance = balance + v.coins,
      commission_balance = commission_balance + v.commission_coins, updated_at = now() where host_id = v.host_id;
    insert into public.earning_entries (host_id, delta, kind, ref_id) values (v.host_id, v.coins, 'withdrawal_release', v.id::text);
  end if;
  update public.withdrawals set status = case when p_approve then 'approved' else 'rejected' end,
    reviewed_by = public.requesting_user_id(), review_note = p_note, updated_at = now()
    where id = v.id returning * into v;
  perform private.audit('withdrawal_' || v.status, 'withdrawal', v.id::text, jsonb_build_object('coins', v.coins, 'was', v_was));
  perform private.notify(v.host_id, 'withdrawal', 'Withdrawal ' || v.status, p_note, jsonb_build_object('withdrawal_id', v.id));
  return v;
end $$;

-- Adds commission beans (rupees ÷ the host rate) to someone's Earnings.
create or replace function private.credit_commission(p_user text, p_minor bigint, p_kind text, p_ref text, p_title text)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare v_rate numeric := (private.setting('withdrawal') ->> 'pkr_per_coin')::numeric; v_beans bigint;
begin
  if p_user is null or p_minor <= 0 or v_rate is null or v_rate <= 0 then return 0; end if;
  v_beans := floor(p_minor / (v_rate * 100))::bigint;
  if v_beans <= 0 then return 0; end if;
  insert into public.creator_earnings (host_id) values (p_user) on conflict (host_id) do nothing;
  update public.creator_earnings set balance = balance + v_beans, commission_balance = commission_balance + v_beans,
    lifetime = lifetime + v_beans, updated_at = now() where host_id = p_user;
  insert into public.earning_entries (host_id, delta, kind, ref_id) values (p_user, v_beans, p_kind, p_ref);
  perform private.notify(p_user, 'withdrawal', p_title,
    v_beans::text || ' beans were added to your Earnings.', jsonb_build_object('beans', v_beans, 'withdrawal_id', p_ref));
  return v_beans;
end $$;
revoke all on function private.credit_commission(text, bigint, text, text, text) from public, anon, authenticated;

-- When a host's withdrawal is paid (by hand or automatically), the agency owner and the owner get their shares.
create or replace function private.credit_withdrawal_shares()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    if new.agency_amount_minor > 0 then
      perform private.credit_commission((select manager_id from public.agencies where id = new.agency_id),
        new.agency_amount_minor, 'agency_commission', new.id::text, 'Agency commission');
    end if;
    if new.owner_amount_minor > 0 then
      perform private.credit_commission(private.setting('withdrawal') ->> 'owner_user_id',
        new.owner_amount_minor, 'owner_share', new.id::text, 'Withdrawal fee share');
    end if;
  end if;
  return new;
end $$;
revoke all on function private.credit_withdrawal_shares() from public, anon, authenticated;
drop trigger if exists withdrawals_credit_shares on public.withdrawals;
create trigger withdrawals_credit_shares after update of status on public.withdrawals
  for each row execute function private.credit_withdrawal_shares();

-- The agency's commission (paisa): earned (paid, already in the agency owner's Earnings) and pending.
create or replace function public.agency_commission(p_agency uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id();
begin
  if coalesce(private.agency_role(p_agency, uid), '') not in ('admin', 'manager') and not public.is_platform_admin() then
    raise exception 'forbidden';
  end if;
  return jsonb_build_object(
    'earned_minor', coalesce((select sum(agency_amount_minor) from public.withdrawals where agency_id = p_agency and status = 'paid'), 0),
    'pending_minor', coalesce((select sum(agency_amount_minor) from public.withdrawals where agency_id = p_agency and status in ('requested', 'approved', 'sending')), 0),
    'pkr_per_coin', (private.setting('withdrawal') ->> 'agency_pkr_per_coin')::numeric);
end $$;
drop function if exists private.agency_commission_totals(uuid);
