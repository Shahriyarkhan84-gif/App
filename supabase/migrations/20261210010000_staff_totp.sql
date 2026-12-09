-- Staff two-step verification on our own server (owner, 10 Dec 2026: "own authenticator check").
-- Clerk's authenticator-app option needs a paid Clerk plan, and Didit codes cost money, so the
-- 6-digit authenticator-app check (RFC 6238 TOTP: Google Authenticator, Microsoft Authenticator,
-- Authy…) now runs here. A correct code marks THIS Clerk session (the token's `sid`) as having passed
-- the second factor for 12 hours; staff_second_factor_ok() accepts that as well as Clerk's own `fva`.
--
-- Secrets and backup-code hashes live in tables nobody but these security definer functions can
-- read. A wrong code is answered with {ok:false} (not an exception) so the failure count survives;
-- 10 wrong codes lock checks for 15 minutes. A code can't be used twice (last_step).

-- Helpers -----------------------------------------------------------------------------------------

-- RFC 4648 base32 (no padding): how authenticator apps take the key.
create or replace function public.base32_encode(p bytea)
returns text language plpgsql immutable set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  bits int := 0;
  val int := 0;
  res text := '';
begin
  for i in 0 .. length(p) - 1 loop
    val := (val << 8) | get_byte(p, i);
    bits := bits + 8;
    while bits >= 5 loop
      res := res || substr(alphabet, ((val >> (bits - 5)) & 31) + 1, 1);
      bits := bits - 5;
    end loop;
    val := val & ((1 << bits) - 1);
  end loop;
  if bits > 0 then res := res || substr(alphabet, ((val << (5 - bits)) & 31) + 1, 1); end if;
  return res;
end;
$$;

-- The 6-digit code for one 30-second step (HMAC-SHA1, dynamic truncation).
create or replace function public.totp_code(p_secret bytea, p_step bigint)
returns text language sql immutable set search_path = pg_catalog, extensions, public
as $$
  with h as (select hmac(int8send(p_step), p_secret, 'sha1') as d),
       o as (select d, get_byte(d, 19) & 15 as off from h)
  select lpad(((((get_byte(d, off) & 127)::bigint << 24) | (get_byte(d, off + 1)::bigint << 16)
               | (get_byte(d, off + 2)::bigint << 8) | get_byte(d, off + 3)::bigint) % 1000000)::text, 6, '0')
  from o
$$;

-- Tables ------------------------------------------------------------------------------------------

create table if not exists public.staff_totp (
  user_id text primary key references public.profiles(id) on delete cascade,
  secret bytea not null,
  confirmed_at timestamptz,
  last_step bigint not null default 0,
  backup_hashes text[] not null default '{}',
  failed_count int not null default 0,
  failed_since timestamptz,
  created_at timestamptz not null default now()
);
alter table public.staff_totp enable row level security;
revoke all on public.staff_totp from public, anon, authenticated;

-- Clerk sessions that passed the authenticator check.
create table if not exists public.staff_step_ups (
  session_id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  verified_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists staff_step_ups_user_idx on public.staff_step_ups (user_id);
alter table public.staff_step_ups enable row level security;
revoke all on public.staff_step_ups from public, anon, authenticated;

-- Internal: check a code for a user. 'ok' | 'wrong' | 'locked'. Never raises, so counts persist.
create or replace function public.staff_totp_check(p_user text, p_code text, p_allow_backup boolean)
returns text language plpgsql security definer set search_path = pg_catalog, extensions, public
as $$
declare
  r public.staff_totp;
  c text := lower(regexp_replace(coalesce(p_code, ''), '[^0-9a-zA-Z]', '', 'g'));
  cur bigint := floor(extract(epoch from now()) / 30)::bigint;
  h text;
begin
  select * into r from public.staff_totp where user_id = p_user for update;
  if not found then return 'wrong'; end if;
  if r.failed_since is not null and r.failed_since <= now() - interval '15 minutes' then
    r.failed_count := 0; r.failed_since := null;
  end if;
  if r.failed_count >= 10 then return 'locked'; end if;

  if c ~ '^[0-9]{6}$' then
    for s in cur - 1 .. cur + 1 loop
      if s > r.last_step and public.totp_code(r.secret, s) = c then
        update public.staff_totp set last_step = s, failed_count = 0, failed_since = null where user_id = p_user;
        return 'ok';
      end if;
    end loop;
  elsif p_allow_backup and length(c) = 8 then
    h := encode(digest(p_user || ':' || c, 'sha256'), 'hex');
    if h = any(r.backup_hashes) then
      update public.staff_totp set backup_hashes = array_remove(backup_hashes, h), failed_count = 0, failed_since = null
        where user_id = p_user;
      return 'ok';
    end if;
  end if;

  update public.staff_totp set failed_count = r.failed_count + 1, failed_since = coalesce(r.failed_since, now())
    where user_id = p_user;
  return 'wrong';
end;
$$;

-- Internal: mark the calling Clerk session as verified for 12 hours.
create or replace function public.staff_step_up_record(p_user text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_sid text := nullif(auth.jwt() ->> 'sid', '');
begin
  if v_sid is null then return; end if;
  delete from public.staff_step_ups where user_id = p_user and expires_at < now();
  insert into public.staff_step_ups (session_id, user_id, expires_at) values (v_sid, p_user, now() + interval '12 hours')
  on conflict (session_id) do update set user_id = excluded.user_id, verified_at = now(), expires_at = excluded.expires_at;
end;
$$;

-- Internal: 10 new backup codes (shown once; only their hashes are kept).
create or replace function public.staff_totp_make_backup_codes(p_user text)
returns text[] language plpgsql security definer set search_path = pg_catalog, extensions, public
as $$
declare
  codes text[] := '{}';
  c text;
begin
  for i in 1 .. 10 loop
    c := lower(public.base32_encode(gen_random_bytes(5)));
    codes := codes || c;
  end loop;
  update public.staff_totp
    set backup_hashes = (select array_agg(encode(digest(p_user || ':' || x, 'sha256'), 'hex')) from unnest(codes) x)
    where user_id = p_user;
  return (select array_agg(substr(x, 1, 4) || '-' || substr(x, 5, 4)) from unnest(codes) x);
end;
$$;

-- The second-factor check now also accepts a session verified here.
create or replace function public.staff_second_factor_ok()
returns boolean language sql stable security definer set search_path = ''
as $$
  select case
    when not coalesce((select (value ->> 'enforced')::boolean from public.platform_settings where key = 'staff_two_step'), false) then true
    when coalesce((nullif(current_setting('request.jwt.claims', true), '')::jsonb -> 'fva' ->> 1)::int >= 0, false) then true
    else exists (
      select 1 from public.staff_step_ups s
      where s.session_id = nullif(auth.jwt() ->> 'sid', '') and s.user_id = public.requesting_user_id() and s.expires_at > now()
    )
  end
$$;

-- App-facing RPCs ---------------------------------------------------------------------------------

-- { enabled: authenticator set up, verified: this session passed it (or Clerk's own second factor) }
create or replace function public.staff_totp_status()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'enabled', exists (select 1 from public.staff_totp t where t.user_id = public.requesting_user_id() and t.confirmed_at is not null),
    'verified', coalesce((nullif(current_setting('request.jwt.claims', true), '')::jsonb -> 'fva' ->> 1)::int >= 0, false)
      or exists (select 1 from public.staff_step_ups s
                 where s.session_id = nullif(auth.jwt() ->> 'sid', '') and s.user_id = public.requesting_user_id() and s.expires_at > now()))
$$;

-- Start setup: a fresh key (replaces an unfinished one). Refused while two-step is already on.
create or replace function public.staff_totp_begin()
returns jsonb language plpgsql security definer set search_path = pg_catalog, extensions, public
as $$
declare
  uid text := public.requesting_user_id();
  v_secret bytea := gen_random_bytes(20);
  v_label text;
  b32 text;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if exists (select 1 from public.staff_totp where user_id = uid and confirmed_at is not null) then raise exception 'already_on'; end if;
  select coalesce(username, id) into v_label from public.profiles where id = uid;
  if v_label is null then raise exception 'not_authenticated'; end if;
  insert into public.staff_totp (user_id, secret) values (uid, v_secret)
  on conflict (user_id) do update set secret = excluded.secret, last_step = 0, backup_hashes = '{}', created_at = now();
  b32 := public.base32_encode(v_secret);
  return jsonb_build_object('secret', b32,
    'uri', 'otpauth://totp/Zynalive:' || v_label || '?secret=' || b32 || '&issuer=Zynalive&algorithm=SHA1&digits=6&period=30');
end;
$$;

-- Finish setup with the first code: turns two-step on, verifies this session, returns backup codes.
create or replace function public.staff_totp_confirm(p_code text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_result text;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.staff_totp where user_id = uid and confirmed_at is null) then raise exception 'not_started'; end if;
  v_result := public.staff_totp_check(uid, p_code, false);
  if v_result <> 'ok' then return jsonb_build_object('ok', false, 'error', case v_result when 'locked' then 'too_many_attempts' else 'wrong_authenticator_code' end); end if;
  update public.staff_totp set confirmed_at = now() where user_id = uid;
  perform public.staff_step_up_record(uid);
  insert into public.audit_logs (actor_id, actor_kind, action, target_type, target_id, details)
    values (uid, 'user', 'two_step_on', 'user', uid, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'codes', to_jsonb(public.staff_totp_make_backup_codes(uid)));
end;
$$;

-- Sign-in step: a code from the app (or a backup code) verifies this session for 12 hours.
create or replace function public.staff_totp_verify(p_code text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_result text;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if nullif(auth.jwt() ->> 'sid', '') is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.staff_totp where user_id = uid and confirmed_at is not null) then raise exception 'not_started'; end if;
  v_result := public.staff_totp_check(uid, p_code, true);
  if v_result <> 'ok' then return jsonb_build_object('ok', false, 'error', case v_result when 'locked' then 'too_many_attempts' else 'wrong_authenticator_code' end); end if;
  perform public.staff_step_up_record(uid);
  return jsonb_build_object('ok', true);
end;
$$;

-- New backup codes (old ones stop working). Needs a current code.
create or replace function public.staff_totp_new_backup_codes(p_code text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_result text;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.staff_totp where user_id = uid and confirmed_at is not null) then raise exception 'not_started'; end if;
  v_result := public.staff_totp_check(uid, p_code, false);
  if v_result <> 'ok' then return jsonb_build_object('ok', false, 'error', case v_result when 'locked' then 'too_many_attempts' else 'wrong_authenticator_code' end); end if;
  return jsonb_build_object('ok', true, 'codes', to_jsonb(public.staff_totp_make_backup_codes(uid)));
end;
$$;

-- Turn off. Needs a current code (or a backup code).
create or replace function public.staff_totp_disable(p_code text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_result text;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.staff_totp where user_id = uid and confirmed_at is not null) then raise exception 'not_started'; end if;
  v_result := public.staff_totp_check(uid, p_code, true);
  if v_result <> 'ok' then return jsonb_build_object('ok', false, 'error', case v_result when 'locked' then 'too_many_attempts' else 'wrong_authenticator_code' end); end if;
  delete from public.staff_totp where user_id = uid;
  delete from public.staff_step_ups where user_id = uid;
  insert into public.audit_logs (actor_id, actor_kind, action, target_type, target_id, details)
    values (uid, 'user', 'two_step_off', 'user', uid, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

-- The switch: turning it on now also accepts a session verified here.
create or replace function public.set_staff_two_step(p_enforced boolean)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  fva2 int := (nullif(current_setting('request.jwt.claims', true), '')::jsonb -> 'fva' ->> 1)::int;
  stepped boolean := exists (select 1 from public.staff_step_ups s
    where s.session_id = nullif(auth.jwt() ->> 'sid', '') and s.user_id = public.requesting_user_id() and s.expires_at > now());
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

-- Grants ------------------------------------------------------------------------------------------
revoke all on function public.base32_encode(bytea) from public, anon, authenticated;
revoke all on function public.totp_code(bytea, bigint) from public, anon, authenticated;
revoke all on function public.staff_totp_check(text, text, boolean) from public, anon, authenticated;
revoke all on function public.staff_step_up_record(text) from public, anon, authenticated;
revoke all on function public.staff_totp_make_backup_codes(text) from public, anon, authenticated;
revoke all on function public.staff_totp_status() from public, anon;
revoke all on function public.staff_totp_begin() from public, anon;
revoke all on function public.staff_totp_confirm(text) from public, anon;
revoke all on function public.staff_totp_verify(text) from public, anon;
revoke all on function public.staff_totp_new_backup_codes(text) from public, anon;
revoke all on function public.staff_totp_disable(text) from public, anon;
grant execute on function public.staff_totp_status() to authenticated;
grant execute on function public.staff_totp_begin() to authenticated;
grant execute on function public.staff_totp_confirm(text) to authenticated;
grant execute on function public.staff_totp_verify(text) to authenticated;
grant execute on function public.staff_totp_new_backup_codes(text) to authenticated;
grant execute on function public.staff_totp_disable(text) to authenticated;
