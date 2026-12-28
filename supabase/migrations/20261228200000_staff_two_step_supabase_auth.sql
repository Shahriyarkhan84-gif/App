-- Staff two-step verification (20261210010000) only ever recognized a Clerk session (the JWT's
-- `sid` claim). A staff account created through "Create staff ID" (17 Dec 2026) signs in through
-- Supabase Auth instead, whose session claim is named `session_id`, not `sid` -- so
-- staff_step_up_record() silently no-op'd (its `sid` lookup was always null) and
-- staff_second_factor_ok()'s step-up check could never match. With staff_two_step.enforced = true
-- (the live setting), a Supabase-Auth staff account could sign in but could never pass the second
-- factor and so could never actually use any console. Same iss-based branch requesting_user_id()
-- already uses to tell the two session types apart.
create or replace function public.requesting_session_id()
returns text language plpgsql stable set search_path to ''
as $$
begin
  if coalesce(auth.jwt() ->> 'iss', '') like '%/auth/v1' then
    return nullif(auth.jwt() ->> 'session_id', '');
  else
    return nullif(auth.jwt() ->> 'sid', '');
  end if;
end $$;
revoke all on function public.requesting_session_id() from public, anon;
grant execute on function public.requesting_session_id() to authenticated;

create or replace function public.staff_step_up_record(p_user text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_sid text := public.requesting_session_id();
begin
  if v_sid is null then return; end if;
  delete from public.staff_step_ups where user_id = p_user and expires_at < now();
  insert into public.staff_step_ups (session_id, user_id, expires_at) values (v_sid, p_user, now() + interval '12 hours')
  on conflict (session_id) do update set user_id = excluded.user_id, verified_at = now(), expires_at = excluded.expires_at;
end;
$$;

create or replace function public.staff_second_factor_ok()
returns boolean language sql stable security definer set search_path = ''
as $$
  select case
    when not coalesce((select (value ->> 'enforced')::boolean from public.platform_settings where key = 'staff_two_step'), false) then true
    when coalesce((nullif(current_setting('request.jwt.claims', true), '')::jsonb -> 'fva' ->> 1)::int >= 0, false) then true
    else exists (
      select 1 from public.staff_step_ups s
      where s.session_id = public.requesting_session_id() and s.user_id = public.requesting_user_id() and s.expires_at > now()
    )
  end
$$;

create or replace function public.staff_totp_status()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'enabled', exists (select 1 from public.staff_totp t where t.user_id = public.requesting_user_id() and t.confirmed_at is not null),
    'verified', coalesce((nullif(current_setting('request.jwt.claims', true), '')::jsonb -> 'fva' ->> 1)::int >= 0, false)
      or exists (select 1 from public.staff_step_ups s
                 where s.session_id = public.requesting_session_id() and s.user_id = public.requesting_user_id() and s.expires_at > now()))
$$;

create or replace function public.staff_totp_verify(p_code text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_result text;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if public.requesting_session_id() is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.staff_totp where user_id = uid and confirmed_at is not null) then raise exception 'not_started'; end if;
  v_result := public.staff_totp_check(uid, p_code, true);
  if v_result <> 'ok' then return jsonb_build_object('ok', false, 'error', case v_result when 'locked' then 'too_many_attempts' else 'wrong_authenticator_code' end); end if;
  perform public.staff_step_up_record(uid);
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.set_staff_two_step(p_enforced boolean)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  fva2 int := (nullif(current_setting('request.jwt.claims', true), '')::jsonb -> 'fva' ->> 1)::int;
  stepped boolean := exists (select 1 from public.staff_step_ups s
    where s.session_id = public.requesting_session_id() and s.user_id = public.requesting_user_id() and s.expires_at > now());
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_enforced and coalesce(fva2, -1) < 0 and not stepped then raise exception 'two_step_required'; end if;
  insert into public.platform_settings (key, value, updated_at) values ('staff_two_step', jsonb_build_object('enforced', p_enforced), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into public.audit_logs (actor_id, actor_kind, action, target_type, target_id, details)
    values (public.requesting_user_id(), 'user', 'staff_two_step', 'setting', 'staff_two_step', jsonb_build_object('enforced', p_enforced));
  return p_enforced;
end;
$$;
