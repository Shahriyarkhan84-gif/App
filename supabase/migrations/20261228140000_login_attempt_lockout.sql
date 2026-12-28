-- Login lockout (owner diagram, 28 Dec 2026): 5 failed attempts then blocked until the next
-- midnight Pakistan time (a fixed daily reset, not a rolling window) -- for Sign in with ID
-- (id-sign-in) and the consumer email/password screen. Phone sign-in already has the equivalent
-- on Cloudflare (workers/api/src/phoneAuth.ts, phone_login_block); see the sibling migration
-- there for that reset time's own fix (it was wrongly set to noon, not midnight).
--
-- Reserve-then-check, not check-then-increment: the row is locked and the try counted *before*
-- the password is verified, so parallel guesses can't all slip past the limit between a read and
-- a write. A caller that doesn't actually get a wrong-password answer (a correct password that's
-- then rejected for an unrelated reason -- staff/restricted/2FA -- or a 5xx from the auth
-- provider) releases its reservation again so it isn't charged as a failure.
create table if not exists public.login_attempt_block (
  key text primary key,
  tries integer not null default 0,
  blocked_until timestamptz,
  updated_at timestamptz not null default now()
);
revoke all on public.login_attempt_block from public, anon, authenticated;
alter table public.login_attempt_block enable row level security;

create or replace function private.next_midnight_pkt(p_now timestamptz)
returns timestamptz language sql immutable set search_path = ''
as $$
  select (date_trunc('day', p_now at time zone 'Asia/Karachi') + interval '1 day') at time zone 'Asia/Karachi';
$$;

-- Counts one try and reports whether that puts (or keeps) this key blocked. Never raises: a raise
-- here would abort this call's own transaction and roll back the very write it just made, losing
-- the count it was supposed to persist. The caller (loginLockout.ts) turns `blocked: true` into
-- the thrown error instead, in a later statement that has nothing left to lose by raising.
create or replace function private.login_attempt_reserve(p_key text)
returns table (tries integer, blocked boolean) language plpgsql security definer set search_path = ''
as $$
declare v public.login_attempt_block;
begin
  insert into public.login_attempt_block (key) values (p_key) on conflict (key) do nothing;
  select * into v from public.login_attempt_block where key = p_key for update;
  if v.blocked_until is not null and v.blocked_until <= now() then
    v.tries := 0;
    v.blocked_until := null;
  end if;
  if v.blocked_until is not null then
    return query select v.tries, true;
    return;
  end if;
  v.tries := v.tries + 1;
  update public.login_attempt_block
    set tries = v.tries, blocked_until = case when v.tries >= 5 then private.next_midnight_pkt(now()) else null end, updated_at = now()
    where key = p_key;
  return query select v.tries, (v.tries >= 5);
end $$;

-- Undoes one reservation: call after a login attempt that wasn't actually a wrong password/code
-- (it succeeded, or failed for a reason unrelated to the credential itself).
create or replace function private.login_attempt_release(p_key text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.login_attempt_block set tries = greatest(tries - 1, 0), updated_at = now() where key = p_key and blocked_until is null;
end $$;

revoke all on function private.next_midnight_pkt(timestamptz), private.login_attempt_reserve(text), private.login_attempt_release(text) from public, anon, authenticated;
