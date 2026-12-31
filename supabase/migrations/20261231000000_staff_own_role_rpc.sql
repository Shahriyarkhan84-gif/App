-- The portal-role pre-check added to StaffSignIn.tsx (31 Dec 2026, "no owner access" message) read
-- `public.profiles` directly with the client's own `.from('profiles').select('role')` -- but
-- `profiles` has never had a table-level GRANT for `authenticated` (every other read goes through a
-- security definer RPC, same as money/roles/moderation per this project's own rule). That raw read
-- 403'd with "permission denied for table profiles" (42501, a GRANT error, not an RLS-empty-result),
-- and the client code didn't check `error`, only `data` -- so a wrong-portal sign-in and a genuine
-- server/permission error looked identical: `!row` true either way, signing the account out globally
-- (`staffAuthClient.auth.signOut()`) within about a second of a correct password. This is the real
-- cause of the "Secure your account first" screen flashing then bouncing back to sign-in on
-- admin.zynalive.com/h1.zynalive.com -- reproduced locally with full network logging, not guessed:
-- the 403 on `profiles` is immediately followed by a POST to /auth/v1/logout in the real trace.
--
-- Fix: a tiny self-only RPC, same shape as requesting_user_id()/staff_totp_status() above.
create or replace function public.my_staff_role()
returns text language sql stable security definer set search_path = ''
as $$
  select role from public.profiles where id = public.requesting_user_id();
$$;
revoke all on function public.my_staff_role() from public, anon;
grant execute on function public.my_staff_role() to authenticated;
