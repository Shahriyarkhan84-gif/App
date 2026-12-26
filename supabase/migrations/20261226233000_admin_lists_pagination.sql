-- Pagination for the admin console's three biggest lists (owner request, 26 Dec 2026): Users, Hosts
-- and Payments each had a hard limit (200 max) with no way to see past it — adds p_offset, same shape
-- as everything else in 20261105020000_admin_console.sql, which this migration otherwise doesn't change.

drop function if exists public.admin_users(text, int);
create or replace function public.admin_users(p_q text default null, p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare q text := nullif(trim(coalesce(p_q, '')), '');
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'display_name', p.display_name, 'username', p.username, 'user_number', p.user_number,
      'avatar_url', p.avatar_url, 'role', p.role, 'status', p.status, 'status_until', p.status_until,
      'country', p.country, 'created_at', p.created_at, 'deleted_at', p.deleted_at,
      'coin_balance', (select w.coin_balance from public.wallets w where w.user_id = p.id),
      'is_host', exists (select 1 from public.hosts h where h.user_id = p.id),
      'open_reports', (select count(*) from public.reports r where r.target_user_id = p.id and r.status in ('open', 'reviewing'))
    ) order by p.created_at desc)
    from (
      select * from public.profiles x
      where q is null
         or x.user_number::text = q
         or x.username ilike '%' || q || '%'
         or x.display_name ilike '%' || q || '%'
         or x.email ilike '%' || q || '%'
      order by x.created_at desc
      limit least(greatest(coalesce(p_limit, 50), 1), 200)
      offset greatest(coalesce(p_offset, 0), 0)
    ) p
  ), '[]'::jsonb);
end $$;

drop function if exists public.admin_hosts(text, text, int);
create or replace function public.admin_hosts(p_q text default null, p_status text default null, p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare q text := nullif(trim(coalesce(p_q, '')), '');
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'user_id', h.user_id, 'display_name', p.display_name, 'username', p.username, 'user_number', p.user_number,
      'avatar_url', p.avatar_url, 'status', h.status, 'verification_status', h.verification_status,
      'agency', (select a.name from public.agencies a where a.id = h.agency_id),
      'live_seconds', h.total_live_seconds, 'created_at', h.created_at,
      'live', exists (select 1 from public.rooms r where r.host_id = h.user_id and r.status = 'live'),
      'beans_balance', (select e.balance from public.creator_earnings e where e.host_id = h.user_id),
      'beans_lifetime', (select e.lifetime from public.creator_earnings e where e.host_id = h.user_id)
    ) order by h.created_at desc)
    from (
      select x.* from public.hosts x join public.profiles pp on pp.id = x.user_id
      where (p_status is null or x.status = p_status or (p_status = 'unverified' and x.verification_status <> 'approved'))
        and (q is null or pp.user_number::text = q or pp.username ilike '%' || q || '%' or pp.display_name ilike '%' || q || '%')
      order by x.created_at desc
      limit least(greatest(coalesce(p_limit, 50), 1), 200)
      offset greatest(coalesce(p_offset, 0), 0)
    ) h
    join public.profiles p on p.id = h.user_id
  ), '[]'::jsonb);
end $$;

drop function if exists public.admin_payments(text, text, int);
create or replace function public.admin_payments(p_q text default null, p_status text default null, p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare q text := nullif(trim(coalesce(p_q, '')), '');
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', x.id, 'user_id', x.user_id, 'display_name', coalesce(p.display_name, p.username), 'user_number', p.user_number,
      'provider', x.provider, 'provider_ref', x.provider_ref, 'amount_minor', x.amount_minor, 'currency', x.currency,
      'coins', x.coins, 'status', x.status, 'paid_at', x.paid_at, 'created_at', x.created_at,
      'agency', (select a.name from public.agencies a where a.id = x.agency_id)
    ) order by x.created_at desc)
    from (
      select y.* from public.payments y join public.profiles pp on pp.id = y.user_id
      where (p_status is null or y.status = p_status)
        and (q is null or pp.user_number::text = q or y.provider_ref = q or y.id::text = q
             or pp.username ilike '%' || q || '%' or pp.display_name ilike '%' || q || '%')
      order by y.created_at desc
      limit least(greatest(coalesce(p_limit, 50), 1), 200)
      offset greatest(coalesce(p_offset, 0), 0)
    ) x
    join public.profiles p on p.id = x.user_id
  ), '[]'::jsonb);
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_users(text, int, int)', 'admin_hosts(text, text, int, int)', 'admin_payments(text, text, int, int)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
