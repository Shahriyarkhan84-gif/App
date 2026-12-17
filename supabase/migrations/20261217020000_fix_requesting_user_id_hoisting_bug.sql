-- Emergency fix, same day as 20261217010000: that migration's requesting_user_id() used a plain
-- SQL-language CASE. Postgres can hoist an uncorrelated subquery out of a CASE THEN branch as an
-- unconditional InitPlan -- it ran the Supabase-Auth lookup (auth.uid(), which casts the JWT's
-- 'sub' claim to uuid) even for Clerk tokens, whose 'sub' is "user_..." and not a uuid. Every
-- Clerk-signed-in request started failing with "invalid input syntax for type uuid" app-wide.
-- plpgsql's IF/ELSE is a procedural branch, not a single planned expression, so only the taken
-- branch ever runs. Verified against both a simulated Clerk JWT and a simulated Supabase Auth JWT.
create or replace function public.requesting_user_id()
returns text language plpgsql stable set search_path = ''
as $$
begin
  if coalesce(auth.jwt() ->> 'iss', '') like '%/auth/v1' then
    return (select id from public.profiles where auth_user_id = auth.uid());
  else
    return nullif(auth.jwt() ->> 'sub', '');
  end if;
end $$;
