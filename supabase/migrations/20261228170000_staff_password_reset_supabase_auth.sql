-- Owner's bug list, 28 Dec 2026, item 5: the admin console's "Reset password" always patched the
-- target's Clerk account -- but a staff account created through "Create staff ID"
-- (20261217050000_owner_create_staff_id.sql) has no Clerk account at all, only a Supabase Auth
-- login (profiles.auth_user_id). Resetting their Clerk password did nothing they could use, and
-- the Edge Function's own id-format check rejected their 'su_...' profile id outright before it
-- even got this far. This migration's half: return the target's auth_user_id (null for an
-- unmigrated Clerk account) so admin-reset-password can reset the right system's password.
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
  return jsonb_build_object('name', coalesce(t.display_name, t.username), 'user_number', t.user_number, 'auth_user_id', t.auth_user_id);
end $$;
