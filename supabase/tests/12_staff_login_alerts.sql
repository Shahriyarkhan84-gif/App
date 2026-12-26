-- Staff login alerting (owner, 26 Dec 2026): a new IP for a staff account raises exactly one
-- deduped owner alert; clients can't read any of it; a non-staff login is ignored.
do $$ begin
  create schema if not exists tests;
  create or replace function tests.ok(cond boolean, label text) returns void language plpgsql as $f$
  begin if not cond then raise exception 'TEST FAILED: %', label; end if; end $f$;
  create or replace function tests.fails(sql text, expect text, label text) returns void language plpgsql as $f$
  begin
    execute sql;
    raise exception 'TEST FAILED (did not error): %', label;
  exception when others then
    if sqlerrm not like '%' || expect || '%' then raise exception 'TEST FAILED (wrong error "%"): %', sqlerrm, label; end if;
  end $f$;
  grant usage on schema tests to authenticated;
  grant execute on all functions in schema tests to authenticated;
end $$;

delete from private.security_alerts where subject_user_id like 'sla_%';
delete from private.staff_logins where user_id like 'sla_%';
delete from public.profiles where id like 'sla_%';

insert into public.profiles (id, display_name, role) values
  ('sla_owner', 'SLA Owner', 'OWNER_ADMIN'),
  ('sla_user', 'SLA User', 'USER')
on conflict (id) do nothing;

do $$
declare v_count int;
begin
  -- First login from a new IP: recorded, and raises one alert.
  perform public.internal_record_staff_login('sla_owner', '203.0.113.1', 'ua-1');
  select count(*) into v_count from private.security_alerts where subject_user_id = 'sla_owner';
  perform tests.ok(v_count = 1, 'new staff IP raises exactly one alert');

  -- Same IP again the same day: no duplicate alert.
  perform public.internal_record_staff_login('sla_owner', '203.0.113.1', 'ua-1');
  select count(*) into v_count from private.security_alerts where subject_user_id = 'sla_owner';
  perform tests.ok(v_count = 1, 'repeat login from the same IP does not duplicate the alert');

  -- A second, different new IP the same day: a second alert.
  perform public.internal_record_staff_login('sla_owner', '198.51.100.9', 'ua-2');
  select count(*) into v_count from private.security_alerts where subject_user_id = 'sla_owner';
  perform tests.ok(v_count = 2, 'a genuinely different new IP raises its own alert');

  -- A non-staff login is never tracked or alerted.
  perform public.internal_record_staff_login('sla_user', '203.0.113.1', 'ua-3');
  select count(*) into v_count from private.staff_logins where user_id = 'sla_user';
  perform tests.ok(v_count = 0, 'a non-staff login is not recorded at all');
end $$;

-- Nobody but the service role can read or call any of this, including SUPER_ADMIN.
select set_config('request.jwt.claims', '{"sub":"sla_owner"}', false);
set role authenticated;
do $$ begin
  perform tests.fails('select 1 from private.security_alerts limit 1', 'permission denied', 'authenticated cannot read security_alerts, even the owner');
  perform tests.fails('select 1 from private.staff_logins limit 1', 'permission denied', 'authenticated cannot read staff_logins');
  perform tests.fails($i$select public.internal_record_staff_login('sla_owner', '1.2.3.4', 'x')$i$, 'permission denied', 'authenticated cannot call internal_record_staff_login directly');
end $$;
reset role;

delete from private.security_alerts where subject_user_id like 'sla_%';
delete from private.staff_logins where user_id like 'sla_%';
delete from public.profiles where id like 'sla_%';
drop schema tests cascade;
