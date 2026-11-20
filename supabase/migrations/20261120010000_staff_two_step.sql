-- Staff two-step verification (owner, 20 Nov 2026): admins, agency staff and resellers sign in with a
-- password AND a code from an authenticator app. The apps require the authenticator to be set up
-- before the admin console, agency portal or reseller center opens; this migration adds the
-- server-side check, behind a switch (platform_settings.staff_two_step.enforced, off until the owner
-- turns it on from a session that itself passed two-step verification).
--
-- Clerk's session token carries `fva` = [minutes since first factor, minutes since second factor];
-- the second value is -1 when the session never passed a second factor.

insert into public.platform_settings (key, value) values ('staff_two_step', '{"enforced": false}')
on conflict (key) do nothing;

-- True when this session may use staff powers: the switch is off, or the token shows a second factor.
create or replace function public.staff_second_factor_ok()
returns boolean language sql stable security definer set search_path = ''
as $$
  select case
    when not coalesce((select (value ->> 'enforced')::boolean from public.platform_settings where key = 'staff_two_step'), false) then true
    else coalesce((nullif(current_setting('request.jwt.claims', true), '')::jsonb -> 'fva' ->> 1)::int >= 0, false)
  end
$$;

-- Admin rights now also need the second factor (when enforced).
create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select p.role in ('OWNER_ADMIN', 'SUPER_ADMIN') and p.deleted_at is null
           and (p.status = 'active' or (p.status_until is not null and p.status_until <= now()))
    from public.profiles p where p.id = public.requesting_user_id()
  ), false) and public.staff_second_factor_ok()
$$;

-- Agency staff: no agency access without the second factor (when enforced).
create or replace function public.admin_agency_ids()
returns setof uuid language sql stable security definer set search_path = ''
as $$
  select agency_id from public.agency_members
  where user_id = public.requesting_user_id() and member_role in ('admin', 'manager') and public.staff_second_factor_ok()
  union
  select id from public.agencies where manager_id = public.requesting_user_id() and public.staff_second_factor_ok()
$$;

create or replace function public.member_agency_ids()
returns setof uuid language sql stable security definer set search_path = ''
as $$
  select agency_id from public.agency_members where user_id = public.requesting_user_id() and public.staff_second_factor_ok()
  union
  select id from public.agencies where manager_id = public.requesting_user_id() and public.staff_second_factor_ok()
$$;

-- Resellers: a send from a reseller's own session needs the second factor (when enforced).
-- Stock top-ups by admins are already covered by is_platform_admin().
create or replace function public.reseller_send_needs_two_step()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.delta < 0 and new.reseller_id = public.requesting_user_id() and not public.staff_second_factor_ok() then
    raise exception 'two_step_required';
  end if;
  return new;
end;
$$;
revoke all on function public.reseller_send_needs_two_step() from public, anon, authenticated;

drop trigger if exists reseller_send_needs_two_step on public.reseller_stock_entries;
create trigger reseller_send_needs_two_step before insert on public.reseller_stock_entries
  for each row execute function public.reseller_send_needs_two_step();

-- The switch. Only platform admins; turning it ON is refused unless this very session passed a
-- second factor, so the owner can't lock themselves out.
create or replace function public.set_staff_two_step(p_enforced boolean)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  fva2 int := (nullif(current_setting('request.jwt.claims', true), '')::jsonb -> 'fva' ->> 1)::int;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_enforced and coalesce(fva2, -1) < 0 then raise exception 'two_step_required'; end if;
  insert into public.platform_settings (key, value, updated_at) values ('staff_two_step', jsonb_build_object('enforced', p_enforced), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into public.audit_logs (actor_id, actor_kind, action, target_type, target_id, details)
    values (public.requesting_user_id(), 'user', 'staff_two_step', 'setting', 'staff_two_step', jsonb_build_object('enforced', p_enforced));
  return p_enforced;
end;
$$;
revoke all on function public.set_staff_two_step(boolean) from public, anon;
grant execute on function public.set_staff_two_step(boolean) to authenticated;
revoke all on function public.staff_second_factor_ok() from public, anon;
grant execute on function public.staff_second_factor_ok() to authenticated;
