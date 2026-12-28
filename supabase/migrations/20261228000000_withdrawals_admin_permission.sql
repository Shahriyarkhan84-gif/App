-- Owner request, 28 Dec 2026: "Fix the admin-can-touch-withdrawals permission gap now."
--
-- 20261226234500 wired has_admin_permission() enforcement into five categories (users, hosts,
-- agencies, moderation, support), but its own comment named withdrawals as still gated only by
-- is_platform_admin() -- true for both OWNER_ADMIN and SUPER_ADMIN -- leaving "which of those
-- should get a category is an owner decision" for withdrawals specifically. The owner's original
-- requirement is "ADMIN: same as Owner but NO withdrawals", so this adds a sixth category that
-- behaves differently from the other five on purpose: it is NOT backfilled onto existing
-- SUPER_ADMINs and NOT auto-granted by the promotion trigger. Every admin starts (and stays, unless
-- the owner explicitly grants it) without withdrawals access -- the opposite default of the other
-- five, which exist to avoid surprise lockouts on deploy. is_owner() (OWNER_ADMIN) is unaffected
-- either way: has_admin_permission() always returns true for the owner.

alter table public.admin_permissions drop constraint admin_permissions_permission_check;
alter table public.admin_permissions add constraint admin_permissions_permission_check
  check (permission in ('users', 'hosts', 'agencies', 'moderation', 'support', 'withdrawals'));

create or replace function public.my_admin_permissions()
returns text[] language plpgsql stable security definer set search_path = ''
as $$
declare v_user text := public.requesting_user_id(); v_role public.app_role;
begin
  if v_user is null then return '{}'; end if;
  select role into v_role from public.profiles where id = v_user;
  if v_role = 'OWNER_ADMIN' then
    return array['users', 'hosts', 'agencies', 'moderation', 'support', 'withdrawals'];
  end if;
  if v_role <> 'SUPER_ADMIN' then return '{}'; end if;
  return coalesce((select array_agg(permission) from public.admin_permissions where user_id = v_user), '{}');
end $$;

-- Admin-side read access to withdrawals goes through RLS, not an RPC -- gate it too so a revoked
-- (or never-granted) permission also hides the raw rows, including payout account details.
drop policy if exists "withdrawals" on public.withdrawals;
create policy "withdrawals" on public.withdrawals for select to authenticated
  using (host_id = public.requesting_user_id()
    or (public.is_platform_admin() and public.has_admin_permission('withdrawals')));

create or replace function public.mark_withdrawal_paid(p_withdrawal_id uuid, p_payout_ref text)
returns withdrawals language plpgsql security definer set search_path = ''
as $$
declare v public.withdrawals;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('withdrawals') then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_payout_ref), '') = '' then raise exception 'invalid_ref'; end if;
  update public.withdrawals set status = 'paid', payout_ref = left(btrim(p_payout_ref), 200), payout_error = null, updated_at = now()
    where id = p_withdrawal_id and status = 'approved' and not auto and payout_attempts = 0 returning * into v;
  if not found then raise exception 'not_found'; end if;
  insert into public.earning_entries (host_id, delta, kind, ref_id) values (v.host_id, 0, 'withdrawal_paid', v.id::text);
  perform private.audit('withdrawal_paid', 'withdrawal', v.id::text, jsonb_build_object('payout_ref', p_payout_ref));
  perform private.notify(v.host_id, 'withdrawal', 'Withdrawal paid', 'Your payout has been sent.', jsonb_build_object('withdrawal_id', v.id));
  return v;
end $$;

create or replace function public.review_withdrawal(p_withdrawal_id uuid, p_approve boolean, p_note text default null)
returns withdrawals language plpgsql security definer set search_path = ''
as $$
declare v public.withdrawals; v_was text;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('withdrawals') then raise exception 'forbidden'; end if;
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

create or replace function public.retry_payout(p_withdrawal_id uuid)
returns withdrawals language plpgsql security definer set search_path = ''
as $$
declare v public.withdrawals;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('withdrawals') then raise exception 'forbidden'; end if;
  update public.withdrawals set auto = true, payout_attempts = least(payout_attempts, 1), payout_error = null, updated_at = now()
   where id = p_withdrawal_id and status = 'approved' and not auto and payout_error is not null
   returning * into v;
  if not found then raise exception 'not_found'; end if;
  perform private.audit('withdrawal_payout_retry', 'withdrawal', v.id::text, '{}');
  return v;
end $$;

-- admin_dashboard()'s payouts_due figure is withdrawal data too (aggregate amounts due by
-- currency) -- hide it from an admin who can't otherwise see withdrawals, same as the rest.
create or replace function public.admin_dashboard()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_day timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  v_week timestamptz := date_trunc('week', now() at time zone 'utc') at time zone 'utc';
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'revenue_today', coalesce((
      select jsonb_agg(jsonb_build_object('currency', currency, 'amount_minor', total) order by total desc)
      from (select lower(currency) as currency, sum(amount_minor) as total from public.payments
            where status = 'paid' and paid_at >= v_day group by 1) t), '[]'::jsonb),
    'gifts_today', (select coalesce(sum(quantity), 0) from public.gifts where created_at >= v_day),
    'new_users_today', (select count(*) from public.profiles where created_at >= v_day),
    'gift_weeks', (
      select jsonb_agg(jsonb_build_object('week', w.start::date, 'coins', coalesce((
        select sum(g.coins_total - g.clawed_coins) from public.gifts g
        where g.created_at >= w.start and g.created_at < w.start + interval '7 days'), 0)) order by w.start)
      from generate_series(v_week - interval '12 weeks', v_week, interval '7 days') as w(start)),
    'payouts_due', case when public.has_admin_permission('withdrawals') then coalesce((
      select jsonb_agg(jsonb_build_object('currency', currency, 'hosts_minor', hosts, 'agencies_minor', agencies, 'owner_minor', owner_share))
      from (select lower(currency) as currency, sum(amount_minor) as hosts, sum(agency_amount_minor) as agencies, sum(owner_amount_minor) as owner_share
            from public.withdrawals where status in ('requested', 'approved', 'sending') group by 1) t), '[]'::jsonb) else null end,
    'top_hosts', coalesce((
      select jsonb_agg(jsonb_build_object('host_id', host_id, 'name', name, 'coins', coins) order by coins desc)
      from (select g.host_id, coalesce(p.display_name, p.username) as name, sum(g.coins_total - g.clawed_coins) as coins
            from public.gifts g join public.profiles p on p.id = g.host_id
            where g.created_at >= now() - interval '7 days'
            group by 1, 2 having sum(g.coins_total - g.clawed_coins) > 0 order by 3 desc limit 4) t), '[]'::jsonb),
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'reason', reason, 'created_at', created_at) order by created_at desc)
      from (select id, reason, created_at from public.reports where status in ('open', 'reviewing') order by created_at desc limit 4) t), '[]'::jsonb)
  );
end $$;
