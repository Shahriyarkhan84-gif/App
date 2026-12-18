-- Owner, 18 Dec 2026: promoting someone to agency staff (create_agency's manager, add_agency_member,
-- or joining the reseller program) flips is_staff to true the instant it happens. Sign in with ID
-- then immediately refused them with "Staff accounts sign in with email, password and their two-step
-- code" -- even though nobody sets that staff login up the moment they're promoted; most keep using
-- their normal ID + password sign-in for a while, same as any other account.
--
-- The real reason ID sign-in is refused to staff is that it skips the second factor (see
-- 20261121010000_id_sign_in.sql). That only matters once the account actually has one: staff_totp
-- (20261210010000_staff_totp.sql) is this app's own two-step record, confirmed_at set only once the
-- owner/admin/agency owner's new hire finishes "Set up two-step verification" on the Me page. Until
-- then, agency/reseller staff keep signing in with their ID exactly as before the promotion (still
-- needs a correct password, same as any account -- id-sign-in's own check, unchanged).
--
-- OWNER_ADMIN and SUPER_ADMIN are untouched and still blocked immediately: both are created directly
-- through "Create staff ID" with a temporary password handed over on the spot (20261217050000), a
-- deliberate handoff rather than a silent promotion, so there's no lockout risk there to fix.
-- A Supabase-Auth staff account (auth_user_id set) is also unaffected -- that branch already only
-- refuses when platform_settings.staff_two_step.enforced is on, which is off today (0.54.17).
create or replace function public.internal_id_sign_in_lookup(p_number bigint)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  p public.profiles;
  is_staff boolean;
  two_step_enforced boolean;
begin
  select * into p from public.profiles where user_number = p_number;
  if not found or p.deleted_at is not null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if p.status <> 'active' and not (p.status_until is not null and p.status_until <= now()) then
    return jsonb_build_object('ok', false, 'reason', 'restricted', 'user_id', p.id, 'auth_user_id', p.auth_user_id);
  end if;

  is_staff := p.role in ('OWNER_ADMIN', 'SUPER_ADMIN', 'AGENCY_ADMIN', 'AGENCY_MEMBER')
     or exists (select 1 from public.agency_members m where m.user_id = p.id)
     or exists (select 1 from public.agencies a where a.manager_id = p.id)
     or exists (select 1 from public.resellers r where r.user_id = p.id and r.active);

  if is_staff and p.auth_user_id is not null then
    select coalesce((value ->> 'enforced')::boolean, false) into two_step_enforced
    from public.platform_settings where key = 'staff_two_step';
    if two_step_enforced then
      return jsonb_build_object('ok', false, 'reason', 'staff', 'user_id', p.id, 'auth_user_id', p.auth_user_id);
    end if;
    return jsonb_build_object('ok', true, 'user_id', p.id, 'auth_user_id', p.auth_user_id);
  end if;

  if is_staff and p.role not in ('OWNER_ADMIN', 'SUPER_ADMIN')
     and not exists (select 1 from public.staff_totp t where t.user_id = p.id and t.confirmed_at is not null) then
    return jsonb_build_object('ok', true, 'user_id', p.id, 'auth_user_id', p.auth_user_id);
  end if;

  if is_staff then
    return jsonb_build_object('ok', false, 'reason', 'staff', 'user_id', p.id);
  end if;

  return jsonb_build_object('ok', true, 'user_id', p.id, 'auth_user_id', p.auth_user_id);
end $$;

revoke all on function public.internal_id_sign_in_lookup(bigint) from public, anon, authenticated;
grant execute on function public.internal_id_sign_in_lookup(bigint) to service_role;
