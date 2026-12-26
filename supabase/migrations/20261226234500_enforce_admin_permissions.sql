-- Owner-configurable Admin permissions (20261226230000) added the admin_permissions table and
-- has_admin_permission(), but nothing ever called it: every admin RPC still gated on
-- is_platform_admin() alone, so toggling a permission off in the UI did nothing. This wires
-- enforcement into the RPCs behind the five sections the toggle UI actually covers (users, hosts,
-- agencies, moderation, support) -- always as is_platform_admin() AND has_admin_permission(x), never
-- has_admin_permission() alone, so a demoted admin with leftover permission rows still can't pass.
--
-- Everything else gated by is_platform_admin() (payments, withdrawals, resellers, revenue, coin
-- packages, gifts, frames, word filters, staff/2FA, events, IP blocks, agency creation/status) has
-- no matching permission category yet and is left as-is -- see the weekly security report for
-- 2026-12-26 for the full list; which of those should get a category is an owner decision.

-- Backfill: every existing SUPER_ADMIN gets all five permissions, so this migration changes nothing
-- for them until the owner actually revokes one in the UI (no surprise lockout on deploy).
insert into public.admin_permissions (user_id, permission, granted_by)
select p.id, perm, p.id
from public.profiles p, unnest(array['users', 'hosts', 'agencies', 'moderation', 'support']) as perm
where p.role = 'SUPER_ADMIN'
on conflict (user_id, permission) do nothing;

-- Any row that becomes SUPER_ADMIN -- through set_user_role, a direct write, or a fixture insert --
-- starts with all five permissions, so promotion never silently locks someone out of what
-- is_platform_admin() already let them do. on conflict do nothing: a resurrected row never
-- overwrites a permission the owner already revoked.
create or replace function private.grant_default_admin_permissions()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.role = 'SUPER_ADMIN' then
    insert into public.admin_permissions (user_id, permission, granted_by)
    select new.id, perm, new.id from unnest(array['users', 'hosts', 'agencies', 'moderation', 'support']) as perm
    on conflict (user_id, permission) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists profiles_default_admin_permissions on public.profiles;
create trigger profiles_default_admin_permissions
  after insert or update of role on public.profiles
  for each row execute function private.grant_default_admin_permissions();

-- Demotion: a SUPER_ADMIN moved to any other role loses their permission rows immediately, so they
-- can't keep access via a stale row if ever promoted back without the owner re-granting.
create or replace function public.set_user_role(p_user text, p_role public.app_role)
returns public.profiles language plpgsql security definer set search_path = ''
as $$
declare v public.profiles; v_current public.app_role;
begin
  if not public.is_owner() then raise exception 'forbidden'; end if;
  if p_user = public.requesting_user_id() then raise exception 'cannot_change_own_role'; end if;
  if p_role = 'OWNER_ADMIN' then raise exception 'forbidden'; end if;
  select role into v_current from public.profiles where id = p_user;
  if not found then raise exception 'not_found'; end if;
  if v_current = 'OWNER_ADMIN' then raise exception 'forbidden'; end if;
  update public.profiles set role = p_role where id = p_user returning * into v;
  if p_role <> 'SUPER_ADMIN' then
    delete from public.admin_permissions where user_id = p_user;
  end if;
  perform private.audit('role_changed', 'user', p_user, jsonb_build_object('role', p_role, 'was', v_current));
  return v;
end $$;

-- users --------------------------------------------------------------------
create or replace function public.admin_users(p_q text default null, p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare q text := nullif(trim(coalesce(p_q, '')), '');
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('users') then raise exception 'forbidden'; end if;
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

create or replace function public.admin_user_detail(p_user text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare p public.profiles;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('users') then raise exception 'forbidden'; end if;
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
    'host', (select jsonb_build_object('status', h.status, 'verification_status', h.verification_status, 'verification_method', h.verification_method,
               'live_seconds', h.total_live_seconds,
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

create or replace function public.admin_lift_restriction(p_user text, p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('users') then raise exception 'forbidden'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  update public.profiles set status = 'active', status_until = null
    where id = p_user and status <> 'active' and deleted_at is null;
  if not found then raise exception 'not_restricted'; end if;
  perform private.audit('moderation_lifted', 'user', p_user, jsonb_build_object('reason', p_reason));
  perform private.notify(p_user, 'moderation', 'Account notice: restriction lifted', p_reason);
end $$;

-- hosts ----------------------------------------------------------------------
create or replace function public.admin_hosts(p_q text default null, p_status text default null, p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare q text := nullif(trim(coalesce(p_q, '')), '');
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('hosts') then raise exception 'forbidden'; end if;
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

create or replace function public.admin_set_host_status(p_user text, p_status text, p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('hosts') then raise exception 'forbidden'; end if;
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
  if not public.has_admin_permission('hosts') then raise exception 'forbidden'; end if;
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
  if not public.has_admin_permission('hosts') then raise exception 'forbidden'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  select host_id into v_host from public.rooms where id = p_room and status = 'live';
  if v_host is null then raise exception 'not_live'; end if;
  perform private.end_stream(p_room);
  perform private.audit('live_ended_by_admin', 'room', p_room::text, jsonb_build_object('reason', p_reason, 'host', v_host));
  perform private.notify(v_host, 'moderation', 'Your live was ended by the team', p_reason);
end $$;

-- agencies ---------------------------------------------------------------------
create or replace function public.agency_balance_list()
returns table(agency_id uuid, diamond_balance bigint) language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('agencies') then raise exception 'forbidden'; end if;
  return query select a.id, a.diamond_balance from public.agencies a;
end $$;

create or replace function public.agency_requests_admin(p_status text default 'pending')
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('agencies') then raise exception 'forbidden'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'name', r.name, 'whatsapp', r.whatsapp, 'city', r.city, 'status', r.status, 'reason', r.reason,
      'created_at', r.created_at, 'user_id', r.user_id, 'display_name', coalesce(p.display_name, p.username),
      'user_number', p.user_number, 'verified', p.verified_at is not null, 'adult', p.age_check = 'adult'
    ) order by r.created_at desc)
    from (select * from public.agency_requests where status = coalesce(p_status, 'pending') order by created_at desc limit 200) r
    join public.profiles p on p.id = r.user_id
  ), '[]'::jsonb);
end $$;

create or replace function public.admin_set_agency_country(p_agency uuid, p_country text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v text := nullif(upper(trim(coalesce(p_country, ''))), '');
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('agencies') then raise exception 'forbidden'; end if;
  if v is not null and v !~ '^[A-Z]{2}$' then raise exception 'invalid_country'; end if;
  update public.agencies set country = v where id = p_agency;
  if not found then raise exception 'not_found'; end if;
end $$;

-- moderation ---------------------------------------------------------------------
create or replace function public.apply_moderation_action(
  p_user text, p_action text, p_reason text, p_hours int default null, p_report uuid default null
)
returns moderation_actions language plpgsql security definer set search_path = ''
as $$
declare v_role public.app_role;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('moderation') then raise exception 'forbidden'; end if;
  select role into v_role from public.profiles where id = p_user;
  if v_role = 'OWNER_ADMIN' then raise exception 'protected_account'; end if;
  if v_role = 'SUPER_ADMIN' and not public.is_owner() then raise exception 'protected_account'; end if;
  return private.apply_moderation(p_user, p_action, p_reason, p_hours, 'admin', p_report);
end $$;

create or replace function public.dismiss_report(p_report uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('moderation') then raise exception 'forbidden'; end if;
  update public.reports set status = 'dismissed' where id = p_report and status in ('open', 'reviewing');
  if not found then raise exception 'not_found'; end if;
  perform private.audit('report_dismissed', 'report', p_report::text);
end $$;

create or replace function public.review_ai_action(p_action_id bigint, p_approve boolean)
returns ai_actions language plpgsql security definer set search_path = ''
as $$
declare v public.ai_actions;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('moderation') then raise exception 'forbidden'; end if;
  update public.ai_actions set status = case when p_approve then 'approved' else 'rejected' end,
    reviewed_by = public.requesting_user_id(), updated_at = now()
    where id = p_action_id and status = 'proposed' returning * into v;
  if not found then raise exception 'not_found'; end if;
  perform private.audit('ai_action_' || v.status, 'ai_action', v.id::text, jsonb_build_object('type', v.action_type));
  return v;
end $$;

-- support ---------------------------------------------------------------------
create or replace function public.answer_support_ticket(p_id uuid, p_reply text, p_close boolean default false)
returns support_tickets language plpgsql security definer set search_path = ''
as $$
declare v public.support_tickets; v_reply text := nullif(trim(coalesce(p_reply, '')), '');
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('support') then raise exception 'forbidden'; end if;
  if v_reply is null and not p_close then raise exception 'reply_required'; end if;
  if v_reply is not null and char_length(v_reply) > 4000 then raise exception 'reply_too_long'; end if;
  update public.support_tickets
    set ai_reply = coalesce(v_reply, ai_reply), status = case when p_close then 'closed' else 'answered' end, updated_at = now()
    where id = p_id returning * into v;
  if not found then raise exception 'not_found'; end if;
  if v_reply is not null then
    perform private.notify(v.user_id, 'support', 'Support replied', left(v_reply, 140), jsonb_build_object('ticket_id', v.id));
  end if;
  perform private.audit(case when p_close then 'support_closed' else 'support_answered' end, 'support_ticket', p_id::text, '{}'::jsonb);
  return v;
end $$;

-- Admin-side read access to reports/support_tickets goes through RLS, not an RPC -- gate those too
-- so a revoked permission also hides the underlying rows, not just the write actions.
-- Agency staff lost visibility into reports/withdrawals in 20261019030000 (they could otherwise see
-- who reported their hosts, or their hosts' payout accounts) -- that stays removed here.
drop policy if exists "reports" on public.reports;
create policy "reports" on public.reports for select to authenticated
  using (reporter_id = public.requesting_user_id()
    or (public.is_platform_admin() and public.has_admin_permission('moderation')));

drop policy if exists "own tickets" on public.support_tickets;
create policy "own tickets" on public.support_tickets for select to authenticated
  using (user_id = public.requesting_user_id()
    or (public.is_platform_admin() and public.has_admin_permission('support')));
