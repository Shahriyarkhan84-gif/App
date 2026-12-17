-- Owner console: "Create staff ID" (17 Dec 2026). Until now a brand-new Supabase-Auth staff account
-- (internal_create_staff_account, Phase 0's pilot-only RPC) had to be made by hand against the live
-- database. This gives the owner a console action for it instead: a new login (email + temporary
-- password, set by admin-create-staff-id) at a role the owner picks — never OWNER_ADMIN, same rule as
-- set_user_role (20261217040000_owner_console.sql).

create or replace function public.internal_owner_create_staff_id(
  p_owner text, p_auth_user_id uuid, p_display_name text, p_role public.app_role
) returns public.profiles language plpgsql security definer set search_path = ''
as $$
declare o public.profiles; v_id text := 'su_' || replace(p_auth_user_id::text, '-', ''); v public.profiles;
begin
  select * into o from public.profiles where id = p_owner;
  if not found or o.role <> 'OWNER_ADMIN' or o.deleted_at is not null or o.status <> 'active' then
    raise exception 'forbidden';
  end if;
  if p_role not in ('SUPER_ADMIN', 'AGENCY_ADMIN', 'AGENCY_MEMBER') then raise exception 'invalid_role'; end if;
  if nullif(trim(p_display_name), '') is null then raise exception 'name_required'; end if;

  insert into public.profiles (id, auth_user_id, display_name, role) values (v_id, p_auth_user_id, left(trim(p_display_name), 50), p_role)
    returning * into v;
  insert into public.wallets (user_id) values (v_id);
  -- Not private.audit(): this runs under the service role (no JWT), so requesting_user_id() would
  -- record a null actor. p_owner is already verified above, same as internal_staff_password_reset.
  insert into public.audit_logs (actor_id, actor_kind, action, target_type, target_id, details)
    values (p_owner, 'user', 'staff_id_created', 'user', v_id, jsonb_build_object('role', p_role));
  return v;
end $$;

revoke all on function public.internal_owner_create_staff_id(text, uuid, text, public.app_role) from public, anon, authenticated;
grant execute on function public.internal_owner_create_staff_id(text, uuid, text, public.app_role) to service_role;
