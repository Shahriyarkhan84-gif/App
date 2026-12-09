-- Phone sign-in with Didit codes (owner, 9 Dec 2026). The phone-otp Edge Function proves the number
-- with Didit, finds the Clerk account by phone, and asks here whether that account may use a one-minute
-- sign-in ticket. Same rules as ID login (internal_id_sign_in_lookup): staff and restricted accounts are
-- refused. An account with no profile yet (brand new) is fine. Callable by the service role only.
create or replace function public.internal_user_sign_in_check(p_user text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare p public.profiles;
begin
  select * into p from public.profiles where id = p_user;
  if not found then return jsonb_build_object('ok', true); end if;
  if p.deleted_at is not null then return jsonb_build_object('ok', false, 'reason', 'restricted'); end if;
  if p.status <> 'active' and not (p.status_until is not null and p.status_until <= now()) then
    return jsonb_build_object('ok', false, 'reason', 'restricted');
  end if;
  if p.role in ('OWNER_ADMIN', 'SUPER_ADMIN', 'AGENCY_ADMIN', 'AGENCY_MEMBER')
     or exists (select 1 from public.agency_members m where m.user_id = p.id)
     or exists (select 1 from public.agencies a where a.manager_id = p.id)
     or exists (select 1 from public.resellers r where r.user_id = p.id and r.active) then
    return jsonb_build_object('ok', false, 'reason', 'staff');
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.internal_user_sign_in_check(text) from public, anon, authenticated;
grant execute on function public.internal_user_sign_in_check(text) to service_role;
