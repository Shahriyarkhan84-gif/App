-- Health checks every 5 minutes (owner, 10 Dec 2026: "AI self-healing & monitoring layer", safe parts).
-- The `health-check` Edge Function tests login, live video, wallet, API, chat, storage and payments,
-- makes only safe fixes (payments Stripe itself confirms, rooms LiveKit already closed), files
-- anything riskier as an ai_actions proposal for the owner, records each run here and emails the
-- owner when something breaks or recovers, plus a weekly report.
--
-- Scheduling uses pg_cron + pg_net when the database has them (Supabase does; the test database
-- doesn't, so that part is skipped there). The function's key and the project URL are read from
-- Supabase Vault at run time (secrets `health_check_key` and `project_url`), never stored in code.

create table if not exists public.health_runs (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now(),
  ok boolean not null,
  checks jsonb not null default '[]',
  fixes jsonb not null default '{}',
  duration_ms int
);
create index if not exists health_runs_ran_at_idx on public.health_runs (ran_at desc);
alter table public.health_runs enable row level security;
revoke all on public.health_runs from public, anon, authenticated;
grant select on public.health_runs to authenticated;
drop policy if exists "admins read health runs" on public.health_runs;
create policy "admins read health runs" on public.health_runs for select to authenticated using (public.is_platform_admin());

-- The caller of health-check must present the key kept in Vault.
create or replace function public.internal_health_key_ok(p_key text)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare v text;
begin
  if p_key is null or length(p_key) < 32 then return false; end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into v using 'health_check_key';
  return v is not null and v = p_key;
exception when others then
  return false;
end;
$$;

-- Numbers the checks and the weekly report need, in one round trip.
create or replace function public.internal_health_snapshot()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'stuck_payments', (select count(*) from public.payments where status = 'pending' and provider = 'stripe' and provider_ref is not null and created_at < now() - interval '15 minutes'),
    'live_rooms', (select count(*) from public.rooms where status = 'live'),
    'wallets', (select count(*) from public.wallets),
    'messages_1h', (select count(*) from public.direct_messages where created_at > now() - interval '1 hour'),
    'new_users_7d', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'payments_7d', (select count(*) from public.payments where status = 'paid' and created_at > now() - interval '7 days'),
    'db_size_mb', (select (pg_database_size(current_database()) / 1048576)::int)
  )
$$;

revoke all on function public.internal_health_key_ok(text) from public, anon, authenticated;
revoke all on function public.internal_health_snapshot() from public, anon, authenticated;
grant execute on function public.internal_health_key_ok(text) to service_role;
grant execute on function public.internal_health_snapshot() to service_role;

-- Every 5 minutes, and the weekly report on Mondays 04:07 UTC (9:07 am in Pakistan).
do $outer$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_cron;
    create extension if not exists pg_net;
    perform cron.unschedule(jobname) from cron.job where jobname in ('health-check-5min', 'health-check-weekly');
    perform cron.schedule('health-check-5min', '*/5 * * * *', $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/health-check',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-health-key', (select decrypted_secret from vault.decrypted_secrets where name = 'health_check_key')),
        body := '{}'::jsonb, timeout_milliseconds := 30000)
    $job$);
    perform cron.schedule('health-check-weekly', '7 4 * * 1', $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/health-check?report=weekly',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-health-key', (select decrypted_secret from vault.decrypted_secrets where name = 'health_check_key')),
        body := '{}'::jsonb, timeout_milliseconds := 30000)
    $job$);
  end if;
end
$outer$;
