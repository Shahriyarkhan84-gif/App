-- Owner console (h1.zynalive.com), 17 Dec 2026. Today OWNER_ADMIN and SUPER_ADMIN are one
-- undifferentiated tier (is_platform_admin()); this makes OWNER_ADMIN consistently senior, so the
-- owner portal can give OWNER_ADMIN-only power without trusting the client.
--
-- is_platform_admin() and current_app_role() are left untouched: every login depends on them
-- (see 20261019030000_security_fixes.sql, d47a890's lesson on editing auth helpers).

create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select p.role = 'OWNER_ADMIN' and p.deleted_at is null
           and (p.status = 'active' or (p.status_until is not null and p.status_until <= now()))
    from public.profiles p where p.id = public.requesting_user_id()
  ), false)
$$;
revoke all on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

-- Was SUPER_ADMIN-only, so an OWNER_ADMIN could not change anyone's role (bug: staff_password_reset
-- and internal_staff_password_reset already treat OWNER_ADMIN as senior to SUPER_ADMIN). Now:
-- only the owner changes roles, never their own, never an OWNER_ADMIN's (promote/demote stays a
-- manual, DB-level action — too sensitive for a console button), and this RPC never grants OWNER_ADMIN.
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
  perform private.audit('role_changed', 'user', p_user, jsonb_build_object('role', p_role, 'was', v_current));
  return v;
end $$;

-- Was: only a SUPER_ADMIN target was protected, and only another SUPER_ADMIN could moderate one —
-- an OWNER_ADMIN target had no protection at all. Now OWNER_ADMIN is never moderatable by anyone,
-- and a SUPER_ADMIN target can only be moderated by the owner (matches staff_password_reset's rule).
create or replace function public.apply_moderation_action(
  p_user text, p_action text, p_reason text, p_hours int default null, p_report uuid default null
)
returns public.moderation_actions language plpgsql security definer set search_path = ''
as $$
declare v_role public.app_role;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  select role into v_role from public.profiles where id = p_user;
  if v_role = 'OWNER_ADMIN' then raise exception 'protected_account'; end if;
  if v_role = 'SUPER_ADMIN' and not public.is_owner() then raise exception 'protected_account'; end if;
  return private.apply_moderation(p_user, p_action, p_reason, p_hours, 'admin', p_report);
end $$;

-- "Admins & staff" (owner console): the staff roster everyone with console access can see; only
-- set_user_role (owner-only, above) can change a role.
create or replace function public.list_staff_accounts()
returns table (id text, display_name text, username text, user_number bigint, role public.app_role, status public.account_status, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return query
    select p.id, p.display_name, p.username, p.user_number, p.role, p.status, p.created_at
    from public.profiles p
    where p.role in ('OWNER_ADMIN', 'SUPER_ADMIN', 'AGENCY_ADMIN', 'AGENCY_MEMBER') and p.deleted_at is null
    order by p.role, p.created_at;
end $$;
revoke all on function public.list_staff_accounts() from public, anon;
grant execute on function public.list_staff_accounts() to authenticated;
