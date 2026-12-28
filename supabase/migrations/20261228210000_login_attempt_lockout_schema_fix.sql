-- login_attempt_reserve/release (20261228140000) were put in the `private` schema, like most
-- internal helpers, but loginLockout.ts calls them through adminClient().rpc(...) -- PostgREST
-- only resolves client-callable RPCs in the exposed schema (public), never `private`, whatever
-- role calls them. Every call has been silently failing ("Could not find the function
-- public.login_attempt_reserve..."), caught and logged by reserveLoginAttempt/releaseLoginAttempt
-- without throwing -- so the lockout has never actually engaged for anyone (fails open, not
-- closed: this is a missing protection, not something that was wrongly blocking sign-ins).
-- Move them to public, same as every other admin-client-only internal function in this codebase
-- (e.g. internal_staff_password_reset) -- "revoke ... from public" is the PUBLIC *role*, unrelated
-- to which schema a function lives in, so the existing revoke already keeps anon/authenticated out.
alter function private.login_attempt_reserve(text) set schema public;
alter function private.login_attempt_release(text) set schema public;
