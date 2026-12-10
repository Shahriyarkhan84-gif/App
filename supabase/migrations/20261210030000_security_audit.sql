-- Weekly security audit (owner, 10 Dec 2026: monitoring "Security audits"). Read-only checks the
-- health-check function runs for the weekly report, alerting the owner on anything critical:
--   - public tables with row level security switched off (anyone with the app key could read them);
--   - security definer functions anyone signed out can run, apart from the known pre-sign-in ones;
--   - storage buckets that are public, apart from the ones meant to be.
create or replace function public.internal_security_audit()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_tables jsonb;
  v_funcs jsonb;
  v_buckets jsonb := '[]'::jsonb;
begin
  select coalesce(jsonb_agg(c.relname order by c.relname), '[]'::jsonb) into v_tables
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity;

  select coalesce(jsonb_agg(distinct p.proname), '[]'::jsonb) into v_funcs
  from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef
    and pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
    and p.proname not in ('check_request_ip');

  -- Storage exists on Supabase only (not in the test database).
  if pg_catalog.to_regclass('storage.buckets') is not null then
    execute $q$select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from storage.buckets
      where public and id not in ('avatars', 'covers', 'downloads', 'media')$q$ into v_buckets;
  end if;

  return jsonb_build_object('tables_without_rls', v_tables, 'anon_definer_functions', v_funcs, 'public_buckets', v_buckets);
end;
$$;

revoke all on function public.internal_security_audit() from public, anon, authenticated;
grant execute on function public.internal_security_audit() to service_role;
