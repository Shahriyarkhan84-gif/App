-- Admin console, batch 1 (admin.zynalive.com): Users, Hosts, Live rooms, Payments.
-- Platform admins only (is_platform_admin). Reads return what the owner needs to decide; every
-- change is audited and the person affected is notified. Bans still go through
-- apply_moderation_action(); this adds the missing "lift", host suspend and admin end-live.

create or replace function public.admin_users(p_q text default null, p_limit int default 50)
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
    ) p
  ), '[]'::jsonb);
end $$;

create or replace function public.admin_user_detail(p_user text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare p public.profiles;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  select * into p from public.profiles where id = p_user;
  if not found then raise exception 'not_found'; end if;
  return jsonb_build_object(
    'profile', jsonb_build_object('id', p.id, 'display_name', p.display_name, 'username', p.username, 'user_number', p.user_number,
      'email', p.email, 'avatar_url', p.avatar_url, 'role', p.role, 'status', p.status, 'status_until', p.status_until,
      'country', p.country, 'age_check', p.age_check, 'verified_at', p.verified_at, 'created_at', p.created_at, 'deleted_at', p.deleted_at),
    'wallet', (select jsonb_build_object('coin_balance', w.coin_balance, 'frozen', w.frozen) from public.wallets w where w.user_id = p.id),
    'spent', (select coalesce(jsonb_object_agg(s.currency, s.total), '{}'::jsonb) from (
       select x.currency, sum(x.amount_minor) as total from public.payments x where x.user_id = p.id and x.status = 'paid' group by x.currency) s),
    'gifts_sent_coins', (select coalesce(sum(g.coins_total), 0) from public.gifts g where g.sender_id = p.id),
    'host', (select jsonb_build_object('status', h.status, 'verification_status', h.verification_status, 'live_seconds', h.total_live_seconds,
               'agency', (select a.name from public.agencies a where a.id = h.agency_id),
               'beans_balance', (select e.balance from public.creator_earnings e where e.host_id = h.user_id),
               'beans_lifetime', (select e.lifetime from public.creator_earnings e where e.host_id = h.user_id))
             from public.hosts h where h.user_id = p.id),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'provider', x.provider, 'amount_minor', x.amount_minor, 'currency', x.currency,
                   'coins', x.coins, 'status', x.status, 'created_at', x.created_at) order by x.created_at desc), '[]'::jsonb)
                 from (select * from public.payments where user_id = p.id order by created_at desc limit 10) x),
    'moderation', (select coalesce(jsonb_agg(jsonb_build_object('action', m.action, 'reason', m.reason, 'expires_at', m.expires_at,
                     'source', m.source, 'created_at', m.created_at) order by m.created_at desc), '[]'::jsonb)
                   from (select * from public.moderation_actions where target_user_id = p.id order by created_at desc limit 10) m),
    'reports', (select coalesce(jsonb_agg(jsonb_build_object('reason', r.reason, 'status', r.status, 'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
                from (select * from public.reports where target_user_id = p.id order by created_at desc limit 10) r)
  );
end $$;

-- Ends a temporary or permanent ban or restriction early.
create or replace function public.admin_lift_restriction(p_user text, p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  update public.profiles set status = 'active', status_until = null
    where id = p_user and status <> 'active' and deleted_at is null;
  if not found then raise exception 'not_restricted'; end if;
  perform private.audit('moderation_lifted', 'user', p_user, jsonb_build_object('reason', p_reason));
  perform private.notify(p_user, 'moderation', 'Account notice: restriction lifted', p_reason);
end $$;

create or replace function public.admin_hosts(p_q text default null, p_status text default null, p_limit int default 50)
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
    ) h
    join public.profiles p on p.id = h.user_id
  ), '[]'::jsonb);
end $$;

create or replace function public.admin_set_host_status(p_user text, p_status text, p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_status not in ('active', 'suspended') then raise exception 'invalid_status'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  update public.hosts set status = p_status where user_id = p_user;
  if not found then raise exception 'not_a_host'; end if;
  if p_status = 'suspended' then
    perform private.end_stream(r.id) from public.rooms r where r.host_id = p_user and r.status = 'live';
  end if;
  perform private.audit('host_' || p_status, 'host', p_user, jsonb_build_object('reason', p_reason));
  perform private.notify(p_user, 'moderation', case when p_status = 'suspended' then 'Hosting suspended' else 'Hosting restored' end, p_reason);
end $$;

create or replace function public.admin_live_rooms()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'room_id', r.id, 'title', r.title, 'mode', r.mode, 'viewers', r.viewer_count, 'category', r.category, 'cover_url', r.cover_url,
      'host_id', r.host_id, 'host_name', coalesce(p.display_name, p.username), 'user_number', p.user_number,
      'started_at', s.started_at, 'gift_coins', coalesce(s.gift_coins, 0), 'paused', r.host_paused,
      'open_reports', (select count(*) from public.reports x where x.target_user_id = r.host_id and x.status in ('open', 'reviewing'))
    ) order by r.viewer_count desc nulls last)
    from public.rooms r
    join public.profiles p on p.id = r.host_id
    left join public.streams s on s.id = r.current_stream_id
    where r.status = 'live'
  ), '[]'::jsonb);
end $$;

create or replace function public.admin_end_live(p_room uuid, p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_host text;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  select host_id into v_host from public.rooms where id = p_room and status = 'live';
  if v_host is null then raise exception 'not_live'; end if;
  perform private.end_stream(p_room);
  perform private.audit('live_ended_by_admin', 'room', p_room::text, jsonb_build_object('reason', p_reason, 'host', v_host));
  perform private.notify(v_host, 'moderation', 'Your live was ended by the team', p_reason);
end $$;

create or replace function public.admin_payments(p_q text default null, p_status text default null, p_limit int default 50)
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
    ) x
    join public.profiles p on p.id = x.user_id
  ), '[]'::jsonb);
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'admin_users(text, int)', 'admin_user_detail(text)', 'admin_lift_restriction(text, text)', 'admin_hosts(text, text, int)',
    'admin_set_host_status(text, text, text)', 'admin_live_rooms()', 'admin_end_live(uuid, text)', 'admin_payments(text, text, int)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
