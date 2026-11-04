-- Create an agency (0.13.31): anyone with a verified ID who is 18+ asks for an agency; the owner approves.
--  * agency_requests: one open request per person. Read your own; platform admins read all. No client writes.
--  * request_agency / cancel_agency_request: the applicant (security definer).
--  * agency_requests_admin / review_agency_request / set_agency_status: platform admins only.
--    Approving calls create_agency(), which makes the applicant the agency owner with a 4-digit code.
--  * agency_preview(code): a host sees the agency name before joining (rate-limited).

create table if not exists public.agency_requests (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 80),
  whatsapp text not null check (whatsapp ~ '^\+?[0-9]{10,15}$'),
  city text not null check (char_length(city) between 2 and 60),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  agency_id uuid references public.agencies(id) on delete set null,
  reason text check (reason is null or char_length(reason) <= 300),
  reviewed_by text references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists agency_requests_one_open on public.agency_requests (user_id) where status = 'pending';
create index if not exists agency_requests_status_idx on public.agency_requests (status, created_at desc);
create index if not exists agency_requests_user_idx on public.agency_requests (user_id, created_at desc);

alter table public.agency_requests enable row level security;
revoke all on public.agency_requests from public, anon, authenticated;
grant select on public.agency_requests to authenticated;
drop policy if exists agency_requests_read on public.agency_requests;
create policy agency_requests_read on public.agency_requests for select to authenticated
  using (user_id = public.requesting_user_id() or public.is_platform_admin());

create or replace function public.request_agency(p_name text, p_whatsapp text, p_city text)
returns public.agency_requests language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v public.agency_requests; v_age text; v_verified timestamptz;
  v_phone text := regexp_replace(coalesce(p_whatsapp, ''), '[^0-9+]', '', 'g');
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  select age_check, verified_at into v_age, v_verified from public.profiles where id = uid;
  if v_age = 'minor' then raise exception 'under_18'; end if;
  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
  if v_age is distinct from 'adult' then raise exception 'age_check_required'; end if;
  if v_verified is null then raise exception 'id_not_verified'; end if;
  if exists (select 1 from public.agency_members where user_id = uid) then raise exception 'already_runs_agency'; end if;
  if exists (select 1 from public.agency_requests where user_id = uid and status = 'pending') then raise exception 'agency_request_pending'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 2 then raise exception 'invalid_agency_name'; end if;
  if v_phone !~ '^\+?[0-9]{10,15}$' then raise exception 'invalid_whatsapp'; end if;
  if char_length(trim(coalesce(p_city, ''))) < 2 then raise exception 'invalid_city'; end if;
  insert into public.agency_requests (user_id, name, whatsapp, city)
    values (uid, left(trim(p_name), 80), v_phone, left(trim(p_city), 60)) returning * into v;
  perform private.audit('agency_requested', 'agency_request', v.id::text, jsonb_build_object('name', v.name));
  return v;
end $$;

create or replace function public.cancel_agency_request()
returns void language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_id uuid;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  update public.agency_requests set status = 'cancelled' where user_id = uid and status = 'pending' returning id into v_id;
  if v_id is null then raise exception 'request_not_pending'; end if;
  perform private.audit('agency_request_cancelled', 'agency_request', v_id::text, '{}'::jsonb);
end $$;

-- Requests with the applicant's public name and ID number, newest first (admins only).
create or replace function public.agency_requests_admin(p_status text default 'pending')
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'name', r.name, 'whatsapp', r.whatsapp, 'city', r.city, 'status', r.status, 'reason', r.reason,
      'created_at', r.created_at, 'user_id', r.user_id, 'display_name', coalesce(p.display_name, p.username),
      'user_number', p.user_number, 'verified', p.verified_at is not null, 'adult', p.age_check = 'adult'
    ) order by r.created_at desc)
    from (select * from public.agency_requests where status = coalesce(p_status, 'pending') order by created_at desc limit 200) r
    join public.profiles p on p.id = r.user_id
  ), '[]'::jsonb);
end $$;

create or replace function public.review_agency_request(p_id uuid, p_approve boolean, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v public.agency_requests; v_agency public.agencies;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  select * into v from public.agency_requests where id = p_id for update;
  if not found or v.status <> 'pending' then raise exception 'request_not_pending'; end if;
  if p_approve then
    if exists (select 1 from public.agency_members where user_id = v.user_id) then raise exception 'already_in_agency'; end if;
    v_agency := public.create_agency(v.name, v.user_id);
    update public.agency_requests set status = 'approved', agency_id = v_agency.id, reviewed_by = public.requesting_user_id(), reviewed_at = now()
      where id = p_id;
    insert into public.notifications (user_id, type, title, body, data)
      values (v.user_id, 'agency_approved', 'Your agency is ready', v.name || ' is approved. Your agency code is ' || v_agency.code || '.',
              jsonb_build_object('agency_id', v_agency.id));
  else
    update public.agency_requests set status = 'rejected', reason = left(nullif(trim(p_reason), ''), 300),
      reviewed_by = public.requesting_user_id(), reviewed_at = now() where id = p_id;
    insert into public.notifications (user_id, type, title, body, data)
      values (v.user_id, 'agency_rejected', 'Agency request not approved', coalesce(left(nullif(trim(p_reason), ''), 300), v.name || ' was not approved.'),
              jsonb_build_object('request_id', v.id));
  end if;
  perform private.audit(case when p_approve then 'agency_request_approved' else 'agency_request_rejected' end,
    'agency_request', p_id::text, jsonb_build_object('agency', v_agency.id));
  return jsonb_build_object('status', case when p_approve then 'approved' else 'rejected' end, 'agency_id', v_agency.id, 'code', v_agency.code);
end $$;

create or replace function public.set_agency_status(p_agency uuid, p_status text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_status not in ('active', 'suspended') then raise exception 'invalid_status'; end if;
  update public.agencies set status = p_status where id = p_agency;
  if not found then raise exception 'agency_not_found'; end if;
  perform private.audit('agency_status_set', 'agency', p_agency::text, jsonb_build_object('status', p_status));
end $$;

-- Name and host count of an active agency by code, so a host sees who they're joining. 20 looks per 10 minutes.
create or replace function public.agency_preview(p_code text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v public.agencies;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if not public.internal_rate_limit('agency_preview:' || uid, 20, 600) then raise exception 'rate_limited'; end if;
  select * into v from public.agencies where code = trim(coalesce(p_code, '')) and status = 'active';
  if not found then raise exception 'invalid_agency_code'; end if;
  return jsonb_build_object('name', v.name, 'hosts', (select count(*) from public.hosts where agency_id = v.id));
end $$;

revoke all on function public.request_agency(text, text, text) from public, anon;
revoke all on function public.cancel_agency_request() from public, anon;
revoke all on function public.agency_requests_admin(text) from public, anon;
revoke all on function public.review_agency_request(uuid, boolean, text) from public, anon;
revoke all on function public.set_agency_status(uuid, text) from public, anon;
revoke all on function public.agency_preview(text) from public, anon;
grant execute on function public.request_agency(text, text, text) to authenticated;
grant execute on function public.cancel_agency_request() to authenticated;
grant execute on function public.agency_requests_admin(text) to authenticated;
grant execute on function public.review_agency_request(uuid, boolean, text) to authenticated;
grant execute on function public.set_agency_status(uuid, text) to authenticated;
grant execute on function public.agency_preview(text) to authenticated;
