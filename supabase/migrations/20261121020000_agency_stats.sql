-- Agency center "Data" tab (owner's pick AG6 "Midnight gold", 21 Nov 2026): the last N days of an
-- agency's numbers. Read only; agency admins/managers (and platform admins) only, like agency_commission.
--   rate_pct      the agency's share of a host cash-out (agency_pkr_per_coin / pkr_per_coin, e.g. 4%)
--   days[]        per day: beans the agency's hosts earned from gifts, commission the agency earned (Rs, paid)
--   totals        host beans, host cash-outs (beans), commission earned (Rs, paid), today's host beans
--   hosts         new hosts, hosts who earned, live time (seconds) in the window
create or replace function public.agency_stats(p_agency uuid, p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_days int := least(greatest(coalesce(p_days, 30), 1), 90);
  v_from date := (now() at time zone 'utc')::date - (v_days - 1);
  v_w jsonb := private.setting('withdrawal');
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if coalesce(private.agency_role(p_agency, uid), '') not in ('admin', 'manager') and not public.is_platform_admin() then
    raise exception 'forbidden';
  end if;

  return (
    with h as (select user_id from public.hosts where agency_id = p_agency),
    g as (
      select (gi.created_at at time zone 'utc')::date as d, gi.host_id, sum(gi.host_share) as beans
      from public.gifts gi join h on h.user_id = gi.host_id
      where gi.created_at >= v_from::timestamp at time zone 'utc'
      group by 1, 2),
    w as (
      select (wd.updated_at at time zone 'utc')::date as d, sum(wd.agency_amount_minor) as minor
      from public.withdrawals wd
      where wd.agency_id = p_agency and wd.status = 'paid' and wd.updated_at >= v_from::timestamp at time zone 'utc'
      group by 1),
    days as (select generate_series(v_from, (now() at time zone 'utc')::date, interval '1 day')::date as d)
    select jsonb_build_object(
      'days_count', v_days,
      'rate_pct', case when (v_w ->> 'pkr_per_coin')::numeric > 0 and v_w ? 'agency_pkr_per_coin'
                       then round((v_w ->> 'agency_pkr_per_coin')::numeric / (v_w ->> 'pkr_per_coin')::numeric * 100, 1) end,
      'days', (select coalesce(jsonb_agg(jsonb_build_object(
                  'day', days.d,
                  'host_beans', coalesce((select sum(beans) from g where g.d = days.d), 0),
                  'commission_minor', coalesce((select minor from w where w.d = days.d), 0)) order by days.d), '[]'::jsonb) from days),
      'totals', jsonb_build_object(
        'host_beans', coalesce((select sum(beans) from g), 0),
        'today_host_beans', coalesce((select sum(beans) from g where g.d = (now() at time zone 'utc')::date), 0),
        'commission_minor', coalesce((select sum(minor) from w), 0),
        'cashout_beans', coalesce((select sum(wd.coins) from public.withdrawals wd
                           where wd.agency_id = p_agency and wd.status = 'paid'
                             and wd.updated_at >= v_from::timestamp at time zone 'utc'), 0)),
      'hosts', jsonb_build_object(
        'new', (select count(*) from public.hosts where agency_id = p_agency and created_at >= v_from::timestamp at time zone 'utc'),
        'earning', (select count(distinct host_id) from g),
        'live_seconds', coalesce((
          select sum(greatest(extract(epoch from (coalesce(s.ended_at, now()) - greatest(s.started_at, v_from::timestamp at time zone 'utc'))) - coalesce(s.paused_seconds, 0), 0))::bigint
          from public.streams s join h on h.user_id = s.host_id
          where coalesce(s.ended_at, now()) >= v_from::timestamp at time zone 'utc'), 0))
    ));
end $$;
revoke execute on function public.agency_stats(uuid, int) from public, anon;
grant execute on function public.agency_stats(uuid, int) to authenticated;
