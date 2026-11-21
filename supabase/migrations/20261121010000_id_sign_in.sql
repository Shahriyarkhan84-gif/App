-- Sign in with Zynalive ID + password (owner, 21 Nov 2026, Figma "ID login" → I1).
-- The id-sign-in Edge Function looks the ID number up here, has Clerk check the password, and only
-- then mints a one-minute Clerk sign-in ticket. Staff accounts (admins, agency staff, resellers) are
-- refused: they sign in with email, password and their two-step code on the staff page, and a ticket
-- would skip that second step. Deleted and suspended accounts are refused too.
-- Callable by the service role only. The Edge Function checks the password before acting on 'reason',
-- so callers never learn whether an ID exists or is staff without its password.
create or replace function public.internal_id_sign_in_lookup(p_number bigint)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare p public.profiles;
begin
  select * into p from public.profiles where user_number = p_number;
  if not found or p.deleted_at is not null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if p.status <> 'active' and not (p.status_until is not null and p.status_until <= now()) then
    return jsonb_build_object('ok', false, 'reason', 'restricted', 'user_id', p.id);
  end if;
  if p.role in ('OWNER_ADMIN', 'SUPER_ADMIN', 'AGENCY_ADMIN', 'AGENCY_MEMBER')
     or exists (select 1 from public.agency_members m where m.user_id = p.id)
     or exists (select 1 from public.agencies a where a.manager_id = p.id)
     or exists (select 1 from public.resellers r where r.user_id = p.id and r.active) then
    return jsonb_build_object('ok', false, 'reason', 'staff', 'user_id', p.id);
  end if;
  return jsonb_build_object('ok', true, 'user_id', p.id);
end $$;

revoke all on function public.internal_id_sign_in_lookup(bigint) from public, anon, authenticated;
grant execute on function public.internal_id_sign_in_lookup(bigint) to service_role;
