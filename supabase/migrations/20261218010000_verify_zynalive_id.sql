-- Manual staff verification ("Verify Zynalive ID"), the next phase of the owner's "Zynalive
-- Verified ID & Host Management" architecture spec, after core verification-gates-HOST (17 Dec).
-- Owner, platform admins (OWNER_ADMIN/SUPER_ADMIN) and an agency's own admin/manager can instantly
-- promote a selected user to a verified HOST, without the user going through Didit at all — e.g.
-- an agency owner who has met the person, or an admin handling an edge case. This is the one-click
-- flow from the spec's "Manual Verification by Staff" diagram (Owner/Admin/Agency Owner -> select
-- user -> Verify Zynalive ID -> immediately HOST, badge, moved out of the review queue).
--
-- Permission matrix from the spec: Verify IDs is Owner/Admin (any agency) or Agency Owner (their
-- own agency only) — never a plain User or Verified Host. There's no separate MODERATOR role in
-- this codebase (confirmed: only USER/HOST/AGENCY_MEMBER/AGENCY_ADMIN/OWNER_ADMIN/SUPER_ADMIN
-- exist) and "agency owner" isn't a role either — it's agencies.manager_id / agency_members,
-- exactly like every other agency-scoped RPC here (admin_agency_ids()).
--
-- hosts.verification_method ('ai' | 'manual') is new: tracks whether a host was approved by
-- Didit's automated/Didit-assisted flow or by a staff member clicking this button (or approving a
-- review-queue application by hand, which is just as "manual" as this new RPC) — needed for the
-- owner's later "ID Management Dashboard" phase, which lists this per host.

alter table public.hosts add column verification_method text check (verification_method in ('ai', 'manual'));

create or replace function private.apply_host_decision(p_app public.host_applications) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.hosts
    set verification_status = p_app.status,
        verified_at = case when p_app.status = 'approved' then now() when p_app.status = 'declined' then null else verified_at end,
        agency_id = case when p_app.status = 'approved' and agency_id is null then p_app.agency_id else agency_id end,
        -- A human reviewed it (review_host_application sets reviewed_by) -> manual, same as the new
        -- one-click verify below. Didit's own auto-approval leaves reviewed_by null -> ai.
        verification_method = case when p_app.status = 'approved'
          then (case when p_app.reviewed_by is not null then 'manual' else 'ai' end) else verification_method end
    where user_id = p_app.user_id;

  perform private.notify(p_app.user_id, 'verification',
    case p_app.status
      when 'approved' then 'You''re verified — Host badge unlocked'
      when 'declined' then 'Verification unsuccessful'
      else 'Verification under review' end,
    case p_app.status
      when 'approved' then 'Your identity is confirmed and you''ve earned the Host badge. You can now go live and withdraw earnings.'
      when 'declined' then 'We couldn''t verify your identity. Check your photos and details and try again from Hosting.'
      else 'Our team is checking your details. This usually takes less than a day.' end,
    jsonb_build_object('application_id', p_app.id));
end $$;

-- One-click manual verification: promotes p_user straight to a verified HOST. Works whether they
-- have no hosts row yet (brand-new user, same as a self-serve become_host() but bypassing its own
-- verification_required check entirely — that's the point of staff doing this by hand), already
-- have an unverified/declined hosts row, or have a pending host_applications row this closes out.
create or replace function public.verify_zynalive_id(p_user text, p_note text default null)
returns public.hosts language plpgsql security definer set search_path = ''
as $$
declare
  v_agency uuid;
  v_host public.hosts;
begin
  if p_user is null then raise exception 'user_required'; end if;
  if not exists (select 1 from public.profiles where id = p_user and deleted_at is null) then
    raise exception 'not_found';
  end if;

  -- The agency this user is tied to: their latest application's agency code, or (if they're
  -- already a host, e.g. grandfathered-but-unverified) their existing hosts row's agency.
  select agency_id into v_agency from public.host_applications where user_id = p_user order by created_at desc limit 1;
  if v_agency is null then
    select agency_id into v_agency from public.hosts where user_id = p_user;
  end if;

  if not (public.is_platform_admin() or (v_agency is not null and v_agency in (select public.admin_agency_ids()))) then
    raise exception 'forbidden';
  end if;
  if exists (select 1 from public.hosts where user_id = p_user and verification_status = 'approved') then
    raise exception 'already_verified';
  end if;

  perform private.ensure_host(p_user);

  update public.hosts
    set verification_status = 'approved', verified_at = now(), verification_method = 'manual',
        agency_id = coalesce(agency_id, v_agency)
    where user_id = p_user
    returning * into v_host;

  -- Close out a pending application too, so it drops out of the review queue instead of sitting
  -- there forever next to a host who's already verified.
  update public.host_applications
    set status = 'approved', reviewed_by = public.requesting_user_id(),
        review_note = left(coalesce(nullif(trim(p_note), ''), 'Verified manually by staff'), 500), reviewed_at = now()
    where user_id = p_user and status = 'in_review'
      and created_at = (select max(created_at) from public.host_applications where user_id = p_user);

  perform private.notify(p_user, 'verification', 'You''re verified — Host badge unlocked',
    'A member of our team confirmed your identity. You can now go live and withdraw earnings.',
    jsonb_build_object('method', 'manual'));
  perform private.audit('host_manual_verify', 'user', p_user, jsonb_build_object('note', p_note, 'agency_id', v_agency));
  return v_host;
end $$;

revoke all on function public.verify_zynalive_id(text, text) from public, anon;
grant execute on function public.verify_zynalive_id(text, text) to authenticated;

-- agency_portal(): add the applicant's user id so the agency portal can call verify_zynalive_id.
create or replace function public.agency_portal(p_agency uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_agency public.agencies;
  v_role text;
  v_is_admin boolean;
begin
  if uid is null then raise exception 'not_authenticated'; end if;

  select a.* into v_agency from public.agencies a
    where a.id in (select public.member_agency_ids())
      and (p_agency is null or a.id = p_agency)
    order by a.created_at limit 1;
  if v_agency.id is null then raise exception 'not_agency_member'; end if;

  select case when v_agency.manager_id = uid then 'admin' else m.member_role end into v_role
    from (select 1) x left join public.agency_members m on m.agency_id = v_agency.id and m.user_id = uid;
  v_is_admin := v_role in ('admin', 'manager');

  return jsonb_build_object(
    'agency', jsonb_build_object('id', v_agency.id, 'name', v_agency.name, 'code', v_agency.code, 'status', v_agency.status),
    'role', v_role,
    'stats', jsonb_build_object(
      'hosts', (select count(*) from public.hosts where agency_id = v_agency.id),
      'verified', (select count(*) from public.hosts where agency_id = v_agency.id and verification_status = 'approved'),
      'live_now', (select count(*) from public.rooms r join public.hosts h on h.user_id = r.host_id
                    where h.agency_id = v_agency.id and r.status = 'live'),
      'in_review', (select count(*) from public.host_applications where agency_id = v_agency.id and status = 'in_review'),
      'earnings_lifetime', case when v_is_admin then (select coalesce(sum(e.lifetime), 0) from public.creator_earnings e
                    join public.hosts h on h.user_id = e.host_id where h.agency_id = v_agency.id) end
    ),
    'hosts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', p.id, 'display_name', p.display_name, 'username', p.username, 'avatar_url', p.avatar_url,
        'user_number', p.user_number, 'verification_status', h.verification_status, 'status', h.status,
        'live', r.status = 'live',
        'earnings_lifetime', case when v_is_admin then e.lifetime end
      ) order by (r.status = 'live') desc, p.display_name)
      from public.hosts h
      join public.profiles p on p.id = h.user_id and p.deleted_at is null
      left join public.rooms r on r.host_id = h.user_id
      left join public.creator_earnings e on e.host_id = h.user_id
      where h.agency_id = v_agency.id), '[]'::jsonb),
    'applications', coalesce((
      select jsonb_agg(x.j order by x.created_at desc) from (
        select a.created_at, jsonb_build_object(
          'id', a.id, 'user_id', a.user_id, 'full_name', a.full_name, 'user_number', p.user_number, 'status', a.status,
          'reasons', a.reasons, 'created_at', a.created_at,
          'phone', case when v_is_admin then a.phone end
        ) as j
        from public.host_applications a join public.profiles p on p.id = a.user_id
        where a.agency_id = v_agency.id
        order by a.created_at desc limit 50) x), '[]'::jsonb)
  );
end $$;

-- admin_user_detail(): surface verification_method next to verification_status.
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
