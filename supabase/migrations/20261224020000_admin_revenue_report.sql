-- Owner Reports & Analytics screen (owner, 24 Dec 2026: "fix the Owner Reports & Analytics screen" —
-- the one real content gap left per docs/OWNER_DASHBOARD_SPEC.md). Read-only, platform-admin-only
-- revenue reporting over `payments`, the table every real money path (Stripe, reseller recharge,
-- Google Play, App Store) already writes to. No new tables; nothing here changes the money path.
--
-- Scoped to PKR: it's the dominant market and the only one with a single currency per provider
-- today. Other regions' payments exist but are left out of the money totals (summing different
-- currencies together would be meaningless); `by_currency` breaks out their own totals so nothing
-- is silently dropped from view.

create or replace function public.admin_revenue_report(p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_days int := least(greatest(coalesce(p_days, 30), 7), 90);
  v_since timestamptz := date_trunc('day', now()) - make_interval(days => v_days - 1);
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;

  return jsonb_build_object(
    'days', v_days,
    'kpis', jsonb_build_object(
      'revenue_24h_pkr_minor', coalesce((
        select sum(amount_minor) from public.payments
        where status = 'paid' and currency = 'pkr' and paid_at >= now() - interval '24 hours'
      ), 0),
      'revenue_prior_24h_pkr_minor', coalesce((
        select sum(amount_minor) from public.payments
        where status = 'paid' and currency = 'pkr'
          and paid_at >= now() - interval '48 hours' and paid_at < now() - interval '24 hours'
      ), 0),
      'coins_purchased_24h', coalesce((
        select sum(coins) from public.payments
        where status = 'paid' and paid_at >= now() - interval '24 hours'
      ), 0),
      'gift_owner_share_coins_24h', coalesce((
        select sum(owner_share) from public.gifts where created_at >= now() - interval '24 hours'
      ), 0),
      'new_hosts_7d', coalesce((
        select count(*) from public.hosts where created_at >= now() - interval '7 days'
      ), 0)
    ),
    'revenue_by_day_pkr_minor', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'amount_minor', coalesce(p.total, 0)) order by d.day)
      from generate_series(v_since, date_trunc('day', now()), interval '1 day') d(day)
      left join (
        select date_trunc('day', paid_at) as day, sum(amount_minor) as total
        from public.payments where status = 'paid' and currency = 'pkr' and paid_at >= v_since
        group by 1
      ) p on p.day = d.day
    ), '[]'::jsonb),
    'revenue_by_source', coalesce((
      select jsonb_agg(jsonb_build_object(
        'provider', x.provider, 'via_reseller', x.via_reseller, 'currency', x.currency,
        'count', x.n, 'amount_minor', x.total
      ) order by x.total desc)
      from (
        select provider, (agency_id is not null) as via_reseller, currency,
               count(*) as n, sum(amount_minor) as total
        from public.payments
        where status = 'paid' and paid_at >= v_since
        group by 1, 2, 3
      ) x
    ), '[]'::jsonb),
    'top_gifts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', gc.name, 'icon', gc.icon, 'sent', x.n, 'coins_total', x.total
      ) order by x.total desc)
      from (
        select gift_id, count(*) as n, sum(coins_total) as total
        from public.gifts where created_at >= v_since
        group by 1 order by 3 desc limit 10
      ) x
      join public.gift_catalog gc on gc.id = x.gift_id
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.admin_revenue_report(int) from public, anon;
grant execute on function public.admin_revenue_report(int) to authenticated;
