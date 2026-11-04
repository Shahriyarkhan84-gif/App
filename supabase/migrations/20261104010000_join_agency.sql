-- "Join an agency": a host who is not in an agency yet joins one with the agency's 4-digit code
-- (the same code used at the ID check). Switching agencies is not self-service: a host already in
-- an agency is refused (the owner moves hosts with assign_host_to_agency).
create or replace function public.join_agency(p_code text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_host public.hosts; v_agency public.agencies;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
  select * into v_host from public.hosts where user_id = uid for update;
  if not found then raise exception 'not_a_host'; end if;
  select * into v_agency from public.agencies where code = trim(coalesce(p_code, '')) and status = 'active';
  if not found then raise exception 'invalid_agency_code'; end if;
  if v_host.agency_id is not null then
    if v_host.agency_id = v_agency.id then return jsonb_build_object('agency_id', v_agency.id, 'name', v_agency.name, 'joined', false); end if;
    raise exception 'already_has_agency';
  end if;
  update public.hosts set agency_id = v_agency.id where user_id = uid;
  perform private.audit('host_joined_agency', 'host', uid, jsonb_build_object('agency', v_agency.id));
  return jsonb_build_object('agency_id', v_agency.id, 'name', v_agency.name, 'joined', true);
end $$;
revoke execute on function public.join_agency(text) from public, anon;
grant execute on function public.join_agency(text) to authenticated;

-- The caller's own agency (name only), for hosts who are not agency staff and so can't read agencies.
create or replace function public.my_agency()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('agency_id', a.id, 'name', a.name)
  from public.hosts h join public.agencies a on a.id = h.agency_id
  where h.user_id = public.requesting_user_id()
$$;
revoke execute on function public.my_agency() from public, anon;
grant execute on function public.my_agency() to authenticated;
