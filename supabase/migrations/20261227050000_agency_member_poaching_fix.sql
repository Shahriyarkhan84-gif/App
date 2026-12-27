-- Security fix (IDOR/privilege-escalation audit, 27 Dec 2026): add_agency_member let any
-- agency's own admin/manager recruit ANY existing user into their agency's staff --
-- including a user who already is a host or staff member of a *different* agency --
-- just by knowing their id, with no consent check. That both poaches another agency's
-- host/staff and silently changes the victim's profiles.role to AGENCY_MEMBER (a
-- privilege/authorization field), which also changes how they sign in (staff rules).
-- The existing "add member to other agency" test only checked that p_agency itself must
-- be the caller's own agency (20261226234500 era); it never checked that p_user isn't
-- already committed elsewhere. Platform admins are unaffected (same as before): they can
-- still move anyone, same as assign_host_to_agency.
--
-- Also fixed in the same migration: a non-owner 'manager' of an agency could call this on
-- an existing 'admin'-level member (one the real owner or a platform admin had placed) and
-- demote them to 'agent', since the function only checked the *new* role, never the
-- target's current one. Now only the agency's own owner (agencies.manager_id) or a
-- platform admin may touch a target who is already an 'admin' member or is the agency's
-- owner.
create or replace function public.add_agency_member(p_agency uuid, p_user text, p_member_role text)
returns public.agency_members language plpgsql security definer set search_path = ''
as $$
declare v public.agency_members;
begin
  if p_agency is null or not (public.is_platform_admin() or p_agency in (select public.admin_agency_ids())) then
    raise exception 'forbidden';
  end if;
  if p_member_role not in ('manager', 'agent') and not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.is_platform_admin() then
    -- An agency's own admin/manager may only recruit someone with no other agency tie:
    -- not already a host of a different agency, not already staff of a different agency,
    -- and not the owner of any agency (their own or another's).
    if exists (select 1 from public.hosts where user_id = p_user and agency_id is not null and agency_id <> p_agency) then
      raise exception 'already_with_another_agency';
    end if;
    if exists (select 1 from public.agency_members where user_id = p_user and agency_id <> p_agency) then
      raise exception 'already_with_another_agency';
    end if;
    if exists (select 1 from public.agencies where manager_id = p_user) then
      raise exception 'already_with_another_agency';
    end if;
    -- Only the agency's own owner (not merely an admin/manager member) may add, change or
    -- demote someone who is already an 'admin'-level member.
    if exists (select 1 from public.agency_members where agency_id = p_agency and user_id = p_user and member_role = 'admin')
       and coalesce((select manager_id from public.agencies where id = p_agency), '') <> public.requesting_user_id() then
      raise exception 'forbidden';
    end if;
  end if;
  insert into public.agency_members (agency_id, user_id, member_role) values (p_agency, p_user, p_member_role)
    on conflict (agency_id, user_id) do update set member_role = excluded.member_role
    returning * into v;
  update public.profiles set role = 'AGENCY_MEMBER' where id = p_user and role in ('USER', 'HOST');
  perform private.audit('agency_member_added', 'agency', p_agency::text, jsonb_build_object('user', p_user, 'role', p_member_role));
  return v;
end $$;
