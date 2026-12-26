-- Owner-configurable Admin permissions (owner request, 26 Dec 2026): today every SUPER_ADMIN has
-- every admin power (is_platform_admin() is all-or-nothing); the owner wants to scope individual
-- Admins to only some areas (users, hosts, agencies, moderation, support), per
-- docs/OWNER_DASHBOARD_SPEC.md's Settings row ("Roles/Permissions as their own screen").
--
-- Storage + management RPCs only, same as is_owner()/set_user_role in 20261217040000_owner_console.sql.
-- Wiring individual admin RPCs to check a specific permission (instead of the blanket
-- is_platform_admin()) is follow-on work done per feature, not here — OWNER_ADMIN is unaffected and
-- keeps every power regardless of this table.

create table if not exists public.admin_permissions (
  user_id text not null references public.profiles(id) on delete cascade,
  permission text not null check (permission in ('users', 'hosts', 'agencies', 'moderation', 'support')),
  granted_by text not null references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (user_id, permission)
);
alter table public.admin_permissions enable row level security;
revoke all on public.admin_permissions from anon, authenticated;

-- Owner-only: replaces a SUPER_ADMIN's full permission set. OWNER_ADMIN targets are refused since
-- they already have every power and don't need rows here.
create or replace function public.set_admin_permissions(p_user text, p_permissions text[])
returns void language plpgsql security definer set search_path = ''
as $$
declare v_role public.app_role; v_owner text := public.requesting_user_id();
begin
  if not public.is_owner() then raise exception 'forbidden'; end if;
  select role into v_role from public.profiles where id = p_user;
  if not found then raise exception 'not_found'; end if;
  if v_role <> 'SUPER_ADMIN' then raise exception 'not_an_admin'; end if;
  delete from public.admin_permissions where user_id = p_user;
  insert into public.admin_permissions (user_id, permission, granted_by)
    select p_user, perm, v_owner from unnest(coalesce(p_permissions, '{}'::text[])) as perm;
  perform private.audit('admin_permissions_set', 'user', p_user, jsonb_build_object('permissions', p_permissions));
end $$;
revoke all on function public.set_admin_permissions(text, text[]) from public, anon;
grant execute on function public.set_admin_permissions(text, text[]) to authenticated;

-- The calling Admin's own permissions (OWNER_ADMIN gets every key back, without needing rows).
create or replace function public.my_admin_permissions()
returns text[] language plpgsql stable security definer set search_path = ''
as $$
declare v_user text := public.requesting_user_id(); v_role public.app_role;
begin
  if v_user is null then return '{}'; end if;
  select role into v_role from public.profiles where id = v_user;
  if v_role = 'OWNER_ADMIN' then
    return array['users', 'hosts', 'agencies', 'moderation', 'support'];
  end if;
  if v_role <> 'SUPER_ADMIN' then return '{}'; end if;
  return coalesce((select array_agg(permission) from public.admin_permissions where user_id = v_user), '{}');
end $$;
revoke all on function public.my_admin_permissions() from public, anon;
grant execute on function public.my_admin_permissions() to authenticated;

-- Any platform admin can see any Admin's permission set (owner console "Roles/Permissions" screen).
create or replace function public.admin_permissions_for(p_user text)
returns text[] language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return coalesce((select array_agg(permission) from public.admin_permissions where user_id = p_user), '{}');
end $$;
revoke all on function public.admin_permissions_for(text) from public, anon;
grant execute on function public.admin_permissions_for(text) to authenticated;

-- Helper for individual admin RPCs to adopt as they're scoped to specific permissions (OWNER_ADMIN
-- always passes; a SUPER_ADMIN needs the named permission row).
create or replace function public.has_admin_permission(p_permission text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.is_owner() or exists (
    select 1 from public.admin_permissions
    where user_id = public.requesting_user_id() and permission = p_permission
  )
$$;
revoke all on function public.has_admin_permission(text) from public, anon;
grant execute on function public.has_admin_permission(text) to authenticated;
