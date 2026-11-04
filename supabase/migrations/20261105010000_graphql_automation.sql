-- GraphQL + n8n automations (docs/GRAPHQL_N8N.md).
--
-- 1. GraphQL for the app: Supabase's pg_graphql serves /graphql/v1 from the same tables, views and
--    functions as the REST API, with the same grants and row level security (a user still reads only
--    what RLS allows; money and roles still change only through security definer functions).
-- 2. n8n (self-hosted on Render) gets two read-only views in a separate `automation` schema, through
--    its own login role with SELECT on those views and nothing else. n8n never holds a service key.
-- 3. Events → n8n: new host applications, agency requests, withdrawals, refund requests, reports and
--    support tickets POST a small JSON event (ids and counts, no personal data) to the n8n webhook,
--    signed with a shared secret. Off until the owner sets private.automation_config. Never blocks
--    or fails the insert that triggered it.

-- 1. GraphQL -------------------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_graphql') then
    create extension if not exists pg_graphql;
    -- camelCase field names in the GraphQL schema (profiles.display_name → displayName).
    comment on schema public is '@graphql({"inflect_names": true})';
  end if;
end $$;

-- 2. Read-only views for n8n --------------------------------------------------------------------
create schema if not exists automation;
revoke all on schema automation from public, anon, authenticated;

-- What is waiting for the owner right now.
create or replace view automation.pending_queue as
select
  (select count(*) from public.host_applications where status = 'in_review') as host_applications,
  (select count(*) from public.agency_requests where status = 'pending') as agency_requests,
  (select count(*) from public.withdrawals where status = 'requested') as withdrawals,
  (select count(*) from public.refund_requests where status = 'requested') as refunds,
  (select count(*) from public.reports where status in ('open', 'reviewing')) as reports,
  (select count(*) from public.support_tickets where status in ('open', 'escalated')) as support_tickets,
  now() as checked_at;

-- Yesterday's numbers (Pakistan time), totals only: no names, emails or ids.
create or replace view automation.daily_kpis as
with day as (
  select ((now() at time zone 'Asia/Karachi')::date - 1) as d
), bounds as (
  select (d::timestamp at time zone 'Asia/Karachi') as from_ts, ((d + 1)::timestamp at time zone 'Asia/Karachi') as to_ts, d from day
)
select
  b.d as day,
  (select count(*) from public.profiles p where p.created_at >= b.from_ts and p.created_at < b.to_ts) as signups,
  (select count(distinct x.user_id) from public.payments x where x.status = 'paid' and x.paid_at >= b.from_ts and x.paid_at < b.to_ts) as payers,
  (select coalesce(jsonb_object_agg(r.currency, r.amount_minor), '{}'::jsonb) from (
      select x.currency, sum(x.amount_minor) as amount_minor from public.payments x
      where x.status = 'paid' and x.paid_at >= b.from_ts and x.paid_at < b.to_ts group by x.currency) r) as revenue_minor,
  (select coalesce(sum(g.coins_total), 0) from public.gifts g where g.created_at >= b.from_ts and g.created_at < b.to_ts) as gift_diamonds,
  (select count(*) from public.streams s where s.started_at >= b.from_ts and s.started_at < b.to_ts) as lives_started
from bounds b;

-- The role n8n logs in with is created by the owner (with a password) and made a member of this one:
--   create role n8n_automation login password '…' in role automation_reader;
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'automation_reader') then
    create role automation_reader nologin;
  end if;
end $$;
grant usage on schema automation to automation_reader;
grant select on automation.pending_queue, automation.daily_kpis to automation_reader;

-- 3. Events → n8n -------------------------------------------------------------------------------
create table if not exists private.automation_config (
  id boolean primary key default true check (id),
  webhook_url text check (webhook_url is null or webhook_url ~ '^https://'),
  secret text check (secret is null or char_length(secret) >= 32),
  enabled boolean not null default false
);
alter table private.automation_config enable row level security;
revoke all on private.automation_config from public, anon, authenticated;

create or replace function private.automation_event()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare cfg private.automation_config; v_event text := tg_argv[0];
begin
  select * into cfg from private.automation_config where id;
  if not found or not cfg.enabled or cfg.webhook_url is null or cfg.secret is null then return null; end if;
  if to_regproc('net.http_post') is null then return null; end if;
  begin
    -- Ids and the event name only; n8n reads anything else it needs from the automation views.
    execute 'select net.http_post(url := $1, body := $2, headers := $3)'
      using cfg.webhook_url,
            jsonb_build_object('event', v_event, 'id', to_jsonb(new) ->> 'id', 'at', now()),
            jsonb_build_object('Content-Type', 'application/json', 'X-Zynalive-Secret', cfg.secret);
  exception when others then
    null; -- automations must never break the app
  end;
  return null;
end $$;
revoke all on function private.automation_event() from public, anon, authenticated;

drop trigger if exists automation_host_application on public.host_applications;
create trigger automation_host_application after insert on public.host_applications
  for each row when (new.status = 'in_review') execute function private.automation_event('host_application');
drop trigger if exists automation_agency_request on public.agency_requests;
create trigger automation_agency_request after insert on public.agency_requests
  for each row execute function private.automation_event('agency_request');
drop trigger if exists automation_withdrawal on public.withdrawals;
create trigger automation_withdrawal after insert on public.withdrawals
  for each row execute function private.automation_event('withdrawal');
drop trigger if exists automation_refund on public.refund_requests;
create trigger automation_refund after insert on public.refund_requests
  for each row execute function private.automation_event('refund_request');
drop trigger if exists automation_report on public.reports;
create trigger automation_report after insert on public.reports
  for each row execute function private.automation_event('report');
drop trigger if exists automation_support on public.support_tickets;
create trigger automation_support after insert on public.support_tickets
  for each row execute function private.automation_event('support_ticket');
