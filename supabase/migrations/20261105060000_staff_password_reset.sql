-- Staff password reset (5 Nov 2026). The staff portals (admin./agency./reseller.zynalive.com) have no
-- self-service "forgot password": staff ask the admin, who resets it from the admin console. The
-- `admin-reset-password` Edge Function sets a new password in Clerk (the Clerk secret stays on the
-- server); this function decides whether the caller may do it and writes the audit line.
--
-- Rules: the caller is a platform admin (OWNER_ADMIN / SUPER_ADMIN, active). The target is a staff
-- account: an agency owner or member, an active reseller, or a SUPER_ADMIN. Never the OWNER_ADMIN, never
-- yourself, and only the OWNER_ADMIN can reset a SUPER_ADMIN. Ordinary users reset their own password.
create or replace function public.internal_staff_password_reset(p_admin text, p_target text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare a public.profiles; t public.profiles; v_staff boolean;
begin
  select * into a from public.profiles where id = p_admin;
  if not found or a.role not in ('OWNER_ADMIN', 'SUPER_ADMIN') or a.deleted_at is not null or a.status <> 'active' then
    raise exception 'forbidden';
  end if;
  select * into t from public.profiles where id = p_target;
  if not found or t.deleted_at is not null then raise exception 'not_found'; end if;
  if t.id = a.id then raise exception 'not_yourself'; end if;
  if t.role = 'OWNER_ADMIN' then raise exception 'forbidden'; end if;
  if t.role = 'SUPER_ADMIN' and a.role <> 'OWNER_ADMIN' then raise exception 'forbidden'; end if;
  v_staff := t.role in ('AGENCY_ADMIN', 'AGENCY_MEMBER', 'SUPER_ADMIN')
    or exists (select 1 from public.agency_members m where m.user_id = t.id)
    or exists (select 1 from public.resellers r where r.user_id = t.id and r.active);
  if not v_staff then raise exception 'not_staff'; end if;
  insert into public.audit_logs (actor_id, actor_kind, action, target_type, target_id, details)
    values (a.id, 'user', 'staff_password_reset', 'user', t.id, jsonb_build_object('target_role', t.role));
  return jsonb_build_object('name', coalesce(t.display_name, t.username), 'user_number', t.user_number);
end $$;

revoke all on function public.internal_staff_password_reset(text, text) from public, anon, authenticated;
grant execute on function public.internal_staff_password_reset(text, text) to service_role;
