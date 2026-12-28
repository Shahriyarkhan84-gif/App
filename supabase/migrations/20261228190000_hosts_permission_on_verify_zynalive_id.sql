-- Owner's bug list, 28 Dec 2026, item 6: review_host_application already got the Hosts-permission
-- check (20261228180000), but verify_zynalive_id -- the admin console's other, more direct way to
-- approve a host (used from the user card, not the applications queue) -- still only checked
-- is_platform_admin(), skipping the permission check entirely for admins (it only gated agency
-- staff, who have their own agency-membership check). An admin without Hosts could use this path
-- to approve a host even after the other path was closed.
create or replace function public.verify_zynalive_id(p_user text, p_note text default null::text)
returns hosts
language plpgsql
security definer
set search_path to ''
as $function$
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
  if v_age is distinct from 'adult' then raise exception 'host_age_not_confirmed'; end if;

  select id_status into v_id_status from public.host_applications
    where user_id = p_user order by created_at desc limit 1;
  if v_id_status is distinct from 'Approved' then raise exception 'host_id_not_checked'; end if;

  select agency_id into v_agency from public.hosts where user_id = p_user;
  if v_agency is null then
    select agency_id into v_agency from public.host_applications where user_id = p_user order by created_at desc limit 1;
  end if;

  if public.is_platform_admin() then
    if not public.has_admin_permission('hosts') then raise exception 'forbidden'; end if;
  else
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
end $function$;
