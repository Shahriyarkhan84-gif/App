-- Owner's bug list, 28 Dec 2026, item 2: an agency owner/manager could call verify_zynalive_id()
-- to mark a host verified with no actual ID check -- it only refused a profile already flagged
-- 'minor', so 'unknown' (nobody had ever run the age/ID check at all) sailed straight through.
-- Now requires the same two things the self-serve Didit path already requires before a host goes
-- live: a confirmed adult (age_check = 'adult', not merely "not minor") and a host_applications
-- row whose ID document actually came back Approved (id_status = 'Approved') -- the latest one on
-- file for this user, whichever path it came through (their own Didit submission, or one an
-- agency/admin ran for them). Applies to every caller, platform admins included: this function's
-- whole purpose is to finish an identity check manually, and "manually" should still mean a real ID
-- was looked at, not that the step is skipped.

create or replace function public.verify_zynalive_id(p_user text, p_note text default null)
returns public.hosts language plpgsql security definer set search_path = ''
as $$
declare
  v_agency uuid;
  v_agency_status text;
  v_age text;
  v_id_status text;
  v_host public.hosts;
begin
  if p_user is null then raise exception 'user_required'; end if;
  select age_check into v_age from public.profiles where id = p_user and deleted_at is null;
  if not found then raise exception 'not_found'; end if;
  if v_age = 'minor' then raise exception 'under_age'; end if;
  -- 'unknown' (nobody ever ran an age check) used to sail through here -- the actual bug. Distinct
  -- code from age_check_required (which is about the caller's own age elsewhere): the admin/agency
  -- screen needs its own wording for "this host's" age being unconfirmed.
  if v_age is distinct from 'adult' then raise exception 'host_age_not_confirmed'; end if;

  select id_status into v_id_status from public.host_applications
    where user_id = p_user order by created_at desc limit 1;
  if v_id_status is distinct from 'Approved' then raise exception 'host_id_not_checked'; end if;

  -- The agency this user belongs to: their existing hosts row's agency takes priority (that's
  -- the agency actually vouching for them today); only fall back to their latest application's
  -- agency code when they have no hosts row yet at all.
  select agency_id into v_agency from public.hosts where user_id = p_user;
  if v_agency is null then
    select agency_id into v_agency from public.host_applications where user_id = p_user order by created_at desc limit 1;
  end if;

  if not public.is_platform_admin() then
    if v_agency is null or v_agency not in (select public.admin_agency_ids()) then raise exception 'forbidden'; end if;
    select status into v_agency_status from public.agencies where id = v_agency;
    if v_agency_status is distinct from 'active' then raise exception 'agency_suspended'; end if;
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
