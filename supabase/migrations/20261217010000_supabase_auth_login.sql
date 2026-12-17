-- Phase 0 of retiring Clerk for Supabase Auth (owner, 17 Dec 2026; docs/SUPABASE_AUTH_MIGRATION.md).
-- Additive only: every existing Clerk login keeps working exactly as before. This just teaches
-- requesting_user_id() a second kind of token, for the staff portals' pilot account.

alter table public.profiles add column if not exists auth_user_id uuid unique;

-- A Supabase Auth user is mapped to a profile by this column, never created with one by default.
-- plpgsql, not a plain SQL CASE: a SQL-language CASE let Postgres hoist the auth.uid() subquery
-- out as an unconditional InitPlan, running it even for Clerk tokens -- whose 'sub' isn't a uuid --
-- and breaking every Clerk-signed-in request app-wide. IF/ELSE genuinely only runs the taken branch.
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

-- Service-role only: a brand-new staff account with no Clerk identity at all, logging in only
-- through Supabase Auth. (Moving an *existing* Clerk user onto Supabase Auth is Phase 2's job —
-- that needs the password-migration decision in docs/SUPABASE_AUTH_MIGRATION.md first.)
create or replace function public.internal_create_staff_account(p_auth_user_id uuid, p_display_name text)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_id text := 'su_' || replace(p_auth_user_id::text, '-', '');
begin
  insert into public.profiles (id, auth_user_id, display_name) values (v_id, p_auth_user_id, left(p_display_name, 50));
  insert into public.wallets (user_id) values (v_id);
  return v_id;
end $$;

revoke all on function public.internal_create_staff_account(uuid, text) from public, anon, authenticated;
grant execute on function public.internal_create_staff_account(uuid, text) to service_role;
