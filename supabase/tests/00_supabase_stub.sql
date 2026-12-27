-- Minimal stand-in for the parts of Supabase the migrations rely on, so the
-- schema + must-pass tests can run against plain Postgres (CI and local).
-- NOT applied to real Supabase projects.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;
create or replace function auth.jwt() returns jsonb language sql stable
as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
grant execute on function auth.jwt() to anon, authenticated, service_role;

-- requesting_user_id() calls this for a Supabase Auth token (20261217010000_supabase_auth_login.sql).
create or replace function auth.uid() returns uuid language sql stable
as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- Supabase Vault stand-in: a fixed test secret, so migrations that read a key at call time
-- (health_check_key, payout_encryption_key, ...) exercise their real success path in tests too,
-- not only the "secret missing" branch a live project would hit before the owner sets it.
create schema if not exists vault;
create table if not exists vault.decrypted_secrets (name text primary key, decrypted_secret text);
insert into vault.decrypted_secrets (name, decrypted_secret) values
  ('payout_encryption_key', 'test-only-payout-key-not-for-production-0000')
on conflict (name) do nothing;
grant usage on schema vault to service_role;
grant select on vault.decrypted_secrets to service_role;

grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
