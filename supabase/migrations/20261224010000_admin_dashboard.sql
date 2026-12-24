-- Numbers for the Home tiles of the owner and admin consoles (design "C · Big tiles", 24 Dec 2026).
-- Read-only; platform admins only (the same people who can already call admin_payments).
-- "Today" and weeks are UTC. Money is grouped by currency and never converted.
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
    'payouts_due', coalesce((
      select jsonb_agg(jsonb_build_object('currency', currency, 'hosts_minor', hosts, 'agencies_minor', agencies, 'owner_minor', owner_share))
      from (select lower(currency) as currency, sum(amount_minor) as hosts, sum(agency_amount_minor) as agencies, sum(owner_amount_minor) as owner_share
            from public.withdrawals where status in ('requested', 'approved', 'sending') group by 1) t), '[]'::jsonb),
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

revoke all on function public.admin_dashboard() from public, anon;
grant execute on function public.admin_dashboard() to authenticated;
