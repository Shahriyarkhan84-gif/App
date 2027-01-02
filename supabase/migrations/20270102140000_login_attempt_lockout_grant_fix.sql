-- login_attempt_reserve/release have been silently failing in production with "permission denied
-- for function login_attempt_reserve" ever since they were created (20261228140000): that
-- migration revoked execute from public/anon/authenticated but never granted it to service_role,
-- unlike every other admin-client-only function in this codebase (e.g.
-- internal_staff_password_reset, which does have `service_role=X/postgres` in its ACL). The
-- 20261228210000 schema-location fix moved the functions to the public schema so PostgREST could
-- resolve them, but that alone doesn't grant execute -- confirmed live via function_logs
-- ("login_attempt_reserve failed permission denied for function login_attempt_reserve", every
-- single call since). reserveLoginAttempt/releaseLoginAttempt swallow this error without
-- throwing (by design, so a lockout-system failure never blocks a real sign-in), so the lockout
-- has never actually engaged for anyone -- fails open, not closed.
grant execute on function public.login_attempt_reserve(text) to service_role;
grant execute on function public.login_attempt_release(text) to service_role;
