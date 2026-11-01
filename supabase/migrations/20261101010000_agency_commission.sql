-- Agency commission on withdrawals. 100,000 beans are worth Rs 3,000: the host is paid Rs 2,500
-- (pkr_per_coin 0.025), the host's agency earns Rs 100 (agency_pkr_per_coin 0.001) and the owner
-- keeps the rest, Rs 400. The agency's share is fixed when the host asks to withdraw (the host's
-- active agency at that moment) and counts once the withdrawal is paid; a rejected withdrawal earns
-- nothing. Hosts without an agency: the owner keeps Rs 500. The owner pays agencies by hand and
-- records each payout (record_agency_commission_payout), never more than the agency is owed.

alter table public.withdrawals add column if not exists agency_id uuid references public.agencies(id) on delete set null;
alter table public.withdrawals add column if not exists agency_amount_minor bigint not null default 0;
alter table public.withdrawals drop constraint if exists withdrawals_agency_amount_check;
alter table public.withdrawals add constraint withdrawals_agency_amount_check check (agency_amount_minor >= 0);
create index if not exists withdrawals_agency_idx on public.withdrawals (agency_id) where agency_id is not null;

create table if not exists public.agency_commission_payouts (
  id bigint generated always as identity primary key,
  agency_id uuid not null references public.agencies(id) on delete cascade,
  amount_minor bigint not null check (amount_minor > 0),
  payout_ref text not null check (char_length(payout_ref) between 1 and 200),
  created_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists agency_commission_payouts_agency_idx on public.agency_commission_payouts (agency_id, id desc);
alter table public.agency_commission_payouts enable row level security;
revoke all on public.agency_commission_payouts from anon, authenticated;

update public.platform_settings set value = value || '{"agency_pkr_per_coin": 0.001}'::jsonb
  where key = 'withdrawal' and not (value ? 'agency_pkr_per_coin');

-- Same as before, plus the agency's share.
create or replace function public.request_withdrawal(p_coins bigint, p_payout_method jsonb)
returns public.withdrawals language plpgsql security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_cfg jsonb := private.setting('withdrawal');
  v_rate numeric := (v_cfg ->> 'pkr_per_coin')::numeric;
  v_agency_rate numeric := coalesce((v_cfg ->> 'agency_pkr_per_coin')::numeric, 0);
  v_hold int := coalesce((v_cfg ->> 'hold_days')::int, 14);
  v_recent bigint;
  v_earn public.creator_earnings;
  v_row public.withdrawals;
  v_account text := p_payout_method ->> 'account';
  v_agency uuid;
begin
  if not exists (select 1 from public.hosts where user_id = uid and status = 'active') then raise exception 'not_a_host'; end if;
  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
  if private.host_verification_required('withdraw')
     and (select verification_status from public.hosts where user_id = uid) <> 'approved' then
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
  if not found then raise exception 'insufficient_earnings'; end if;
  select coalesce(sum(delta), 0) into v_recent from public.earning_entries
    where host_id = uid and kind = 'gift' and created_at > now() - make_interval(days => v_hold);
  if v_earn.balance - v_recent < p_coins then raise exception 'insufficient_earnings'; end if;

  -- The host's agency earns its share only while the agency is active.
  select a.id into v_agency from public.hosts h join public.agencies a on a.id = h.agency_id
   where h.user_id = uid and a.status = 'active';

  update public.creator_earnings set balance = balance - p_coins, held = held + p_coins, updated_at = now()
    where host_id = uid;
  insert into public.withdrawals (host_id, coins, amount_minor, currency, payout_method, agency_id, agency_amount_minor)
    values (uid, p_coins, floor(p_coins * v_rate * 100)::bigint, 'pkr',
            jsonb_build_object('type', p_payout_method ->> 'type', 'account', v_account),
            v_agency, case when v_agency is not null and v_agency_rate > 0 then floor(p_coins * v_agency_rate * 100)::bigint else 0 end)
    returning * into v_row;
  insert into public.earning_entries (host_id, delta, kind, ref_id) values (uid, -p_coins, 'withdrawal_hold', v_row.id::text);
  return v_row;
end $$;

-- Totals in paisa: earned (paid withdrawals), pending (requested or approved), paid out, owed.
create or replace function private.agency_commission_totals(p_agency uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'earned_minor', coalesce((select sum(agency_amount_minor) from public.withdrawals where agency_id = p_agency and status = 'paid'), 0),
    'pending_minor', coalesce((select sum(agency_amount_minor) from public.withdrawals where agency_id = p_agency and status in ('requested', 'approved')), 0),
    'paid_minor', coalesce((select sum(amount_minor) from public.agency_commission_payouts where agency_id = p_agency), 0))
$$;
revoke all on function private.agency_commission_totals(uuid) from public, anon, authenticated;

-- The agency's commission, for its admins and managers (and the owner).
create or replace function public.agency_commission(p_agency uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v jsonb;
begin
  if coalesce(private.agency_role(p_agency, uid), '') not in ('admin', 'manager') and not public.is_platform_admin() then
    raise exception 'forbidden';
  end if;
  v := private.agency_commission_totals(p_agency);
  return v || jsonb_build_object(
    'owed_minor', (v ->> 'earned_minor')::bigint - (v ->> 'paid_minor')::bigint,
    'pkr_per_coin', (private.setting('withdrawal') ->> 'agency_pkr_per_coin')::numeric,
    'payouts', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'amount_minor', amount_minor, 'payout_ref', payout_ref, 'created_at', created_at) order by id desc)
                         from (select * from public.agency_commission_payouts where agency_id = p_agency order by id desc limit 20) x), '[]'::jsonb));
end $$;

-- Owner view: every agency's commission.
create or replace function public.agency_commission_list()
returns table (agency_id uuid, earned_minor bigint, pending_minor bigint, paid_minor bigint, owed_minor bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return query
    select a.id, (t ->> 'earned_minor')::bigint, (t ->> 'pending_minor')::bigint, (t ->> 'paid_minor')::bigint,
           (t ->> 'earned_minor')::bigint - (t ->> 'paid_minor')::bigint
    from public.agencies a, lateral private.agency_commission_totals(a.id) t;
end $$;

-- Owner records a commission payout made by hand (JazzCash, Easypaisa, bank). Never more than owed.
create or replace function public.record_agency_commission_payout(p_agency uuid, p_amount_minor bigint, p_payout_ref text)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare v_totals jsonb; v_owed bigint;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_payout_ref), '') = '' then raise exception 'invalid_ref'; end if;
  if p_amount_minor is null or p_amount_minor < 1 then raise exception 'invalid_amount'; end if;
  perform 1 from public.agencies where id = p_agency for update; -- one payout at a time per agency
  if not found then raise exception 'not_found'; end if;
  v_totals := private.agency_commission_totals(p_agency);
  v_owed := (v_totals ->> 'earned_minor')::bigint - (v_totals ->> 'paid_minor')::bigint;
  if p_amount_minor > v_owed then raise exception 'more_than_owed'; end if;
  insert into public.agency_commission_payouts (agency_id, amount_minor, payout_ref, created_by)
    values (p_agency, p_amount_minor, left(btrim(p_payout_ref), 200), public.requesting_user_id());
  perform private.audit('agency_commission_paid', 'agency', p_agency::text,
    jsonb_build_object('amount_minor', p_amount_minor, 'payout_ref', p_payout_ref));
  return v_owed - p_amount_minor;
end $$;

revoke all on function public.agency_commission(uuid), public.agency_commission_list(),
  public.record_agency_commission_payout(uuid, bigint, text) from public, anon;
grant execute on function public.agency_commission(uuid), public.agency_commission_list(),
  public.record_agency_commission_payout(uuid, bigint, text) to authenticated;
