-- Fixes to verify_zynalive_id() (20261218010000), found on review before shipping:
--
-- 1. Agency resolution was backwards: it checked the user's *latest application's* agency before
--    their *existing hosts row's* agency. A host already linked to agency A, whose latest (even
--    declined) application happened to use agency B's code, could be "verified" by B's manager —
--    wrongly let into A, and refused to A's own manager. The host's own agency_id (if they have
--    one) is the one that matters; the application is only a fallback for someone with no hosts
--    row yet.
-- 2. An agency manager/admin could verify their own agency's people even while the agency itself
--    is suspended (platform_settings/agencies.status = 'suspended') — every other agency-scoped
--    action (sending diamonds, the portal's own buttons) is blocked while suspended, this wasn't.
--    Platform admins are unaffected: they can act regardless of any agency's status.
-- 3. The self-serve Didit path unconditionally declines anyone under 18 — this manual path let an
--    agency manager (a third party, with a recruiting incentive) bypass that entirely. Keeps the
--    existing age rule rather than inventing a new policy: refuses outright for a profile with
--    age_check = 'minor', for every caller including platform admins.

create or replace function public.verify_zynalive_id(p_user text, p_note text default null)
returns public.hosts language plpgsql security definer set search_path = ''
as $$
declare
  v_agency uuid;
  v_agency_status text;
  v_age text;
  v_host public.hosts;
begin
  if p_user is null then raise exception 'user_required'; end if;
  select age_check into v_age from public.profiles where id = p_user and deleted_at is null;
  if not found then raise exception 'not_found'; end if;
  if v_age = 'minor' then raise exception 'under_age'; end if;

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
