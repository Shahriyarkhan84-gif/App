-- Lightweight SIEM-style alerting (owner, 26 Dec 2026, from the 8-layer security checklist):
-- flag a staff sign-in from an IP never seen before for that account. Diamond/gift fraud already
-- has its own detector (agents/zynalive_agents/graphs/fraud.py); this fills the other gap --
-- nothing today records who signed in from where. Alert only: no freezes, no new admin screen.

create table private.staff_logins (
  id bigint generated always as identity primary key,
  user_id text not null references public.profiles (id) on delete cascade,
  ip text,
  user_agent text,
  created_at timestamptz not null default now()
);
create index staff_logins_user_idx on private.staff_logins (user_id, created_at desc);
revoke all on private.staff_logins from public, anon, authenticated;

-- Known-IP window in days; a private setting, not a client-readable platform_settings row,
-- so the exact threshold isn't visible in this public repo or to API clients.
create table private.security_settings (
  key text primary key,
  value jsonb not null
);
insert into private.security_settings (key, value) values ('staff_login_known_days', '30');
revoke all on private.security_settings from public, anon, authenticated;

create table private.security_alerts (
  id bigint generated always as identity primary key,
  dedupe_key text not null unique,
  rule text not null,
  subject_user_id text references public.profiles (id) on delete cascade,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
revoke all on private.security_alerts from public, anon, authenticated;

-- Called from id-sign-in (and any other staff login path) right after a successful sign-in.
-- Records the login, and if this IP has never been seen for this user in the known-IP window,
-- raises one deduped alert to the owner -- never to notify_staff(), which would also message
-- the SUPER_ADMIN the alert might be about. public.internal_* so the service-role Edge Function
-- can call it through PostgREST; private.* functions aren't reachable that way.
create or replace function public.internal_record_staff_login(p_user text, p_ip text, p_user_agent text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_known_days int := coalesce((select (value)::int from private.security_settings where key = 'staff_login_known_days'), 30);
  v_seen boolean;
  v_owner text;
  v_dedupe text;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user and role in ('OWNER_ADMIN', 'SUPER_ADMIN')) then
    return; -- only staff logins are tracked
  end if;
  select exists (
    select 1 from private.staff_logins
    where user_id = p_user and ip = p_ip and created_at > now() - make_interval(days => v_known_days)
  ) into v_seen;

  insert into private.staff_logins (user_id, ip, user_agent) values (p_user, p_ip, p_user_agent);

  if v_seen or p_ip is null then
    return;
  end if;
  -- One alert per user+ip+day, so a flaky NAT/VPN IP doesn't spam on every request.
  v_dedupe := 'staff_login_new_ip:' || p_user || ':' || coalesce(p_ip, 'unknown') || ':' || to_char(now(), 'YYYY-MM-DD');
  insert into private.security_alerts (dedupe_key, rule, subject_user_id, detail)
  values (v_dedupe, 'staff_login_new_ip', p_user, jsonb_build_object('user_agent', p_user_agent))
  on conflict (dedupe_key) do nothing;

  if found then
    for v_owner in select id from public.profiles where role = 'OWNER_ADMIN' loop
      perform private.notify(v_owner, 'security_alert', 'New sign-in location for a staff account',
        'A staff account signed in from an IP it has not used in the last ' || v_known_days || ' days. Check Supabase logs if this looks wrong.',
        jsonb_build_object('rule', 'staff_login_new_ip'));
    end loop;
  end if;
end $$;
revoke all on function public.internal_record_staff_login(text, text, text) from public, anon, authenticated;
grant execute on function public.internal_record_staff_login(text, text, text) to service_role;
