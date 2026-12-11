-- Owner, 11 Dec 2026 ("R2 + D1"): every minute, copy public non-money data (live rooms, gift catalog,
-- current events) to the Cloudflare D1 cache through the edge-cache-sync Edge Function. Same key and
-- Vault secrets as the health check. The function does nothing until CLOUDFLARE_API_TOKEN is set.
do $outer$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'edge-cache-sync-1min';
    perform cron.schedule('edge-cache-sync-1min', '* * * * *', $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/edge-cache-sync',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-health-key', (select decrypted_secret from vault.decrypted_secrets where name = 'health_check_key')),
        body := '{}'::jsonb, timeout_milliseconds := 20000)
    $job$);
  end if;
end
$outer$;
