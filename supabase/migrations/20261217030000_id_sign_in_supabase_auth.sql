-- Let a Supabase-Auth staff account (owner, 17 Dec 2026; Marvin's pilot account) sign in with its
-- Zynalive ID too, not just email -- the owner asked for this directly. This account has no Clerk
-- identity at all, so the id-sign-in Edge Function's Clerk password check can never succeed for it
-- (every attempt fell through to "wrong_id_or_password", which is what the owner saw).
--
-- internal_id_sign_in_lookup now also returns auth_user_id, so the Edge Function knows to check the
-- password against Supabase Auth instead of Clerk for this kind of account. The one real security
-- trade-off: ID sign-in skips a second factor (that's why staff were refused here at all), and
-- Supabase-Auth sessions aren't covered by staff_second_factor_ok() yet (known gap, see
-- docs/CHANGELOG.md 0.54.14). So this still refuses when platform_settings.staff_two_step.enforced is
-- on -- today that's off, so Marvin's case works, but the gap must close before enforcement can go on
-- for Supabase-Auth accounts. Plain Clerk staff (no auth_user_id) are refused exactly as before.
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

  if is_staff then
    return jsonb_build_object('ok', false, 'reason', 'staff', 'user_id', p.id);
  end if;

  return jsonb_build_object('ok', true, 'user_id', p.id, 'auth_user_id', p.auth_user_id);
end $$;

revoke all on function public.internal_id_sign_in_lookup(bigint) from public, anon, authenticated;
grant execute on function public.internal_id_sign_in_lookup(bigint) to service_role;
