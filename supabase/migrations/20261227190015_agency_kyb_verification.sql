-- Agency business verification (KYB) with Didit, mirroring host_verification.sql's KYC pattern.
-- vendor_data for a business session is 'biz:<agency id>' -- a separate namespace from a user's
-- own KYC vendor_data (their Clerk id), per Didit's guidance to never mix person and company subjects.

alter table public.agencies
  add column verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'pending', 'in_review', 'approved', 'declined')),
  add column verified_at timestamptz;

create table public.agency_verifications (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  provider text not null default 'didit',
  session_id text not null unique,
  provider_status text not null default 'Not Started',
  status text not null default 'pending'
    check (status in ('unverified', 'pending', 'in_review', 'approved', 'declined')),
  summary jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index agency_verifications_agency_idx on public.agency_verifications (agency_id, created_at desc);

-- Records a new Didit business session for an agency (called by didit-business-session).
create or replace function public.internal_start_agency_verification(p_agency uuid, p_session_id text)
returns public.agency_verifications language plpgsql security definer set search_path = ''
as $$
declare v_agency public.agencies; v_row public.agency_verifications;
begin
  select * into v_agency from public.agencies where id = p_agency for update;
  if not found then raise exception 'not_found'; end if;
  if v_agency.verification_status = 'approved' then raise exception 'already_verified'; end if;
  insert into public.agency_verifications (agency_id, session_id) values (p_agency, p_session_id)
    returning * into v_row;
  update public.agencies set verification_status = 'pending' where id = p_agency;
  return v_row;
end $$;

-- Applies a verified Didit status (called by didit-webhook after re-reading the authoritative
-- decision). Idempotent, same shape as internal_apply_host_verification.
create or replace function public.internal_apply_agency_verification(p_session_id text, p_provider_status text, p_summary jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v public.agency_verifications;
  v_status text := private.map_didit_status(p_provider_status);
  v_latest uuid;
  v_before text;
  v_manager text;
begin
  select * into v from public.agency_verifications where session_id = p_session_id for update;
  if not found then raise exception 'unknown_session'; end if;
  if v.provider_status = p_provider_status then
    return jsonb_build_object('changed', false, 'status', v.status);
  end if;

  update public.agency_verifications
    set provider_status = p_provider_status, status = v_status, summary = coalesce(p_summary, '{}'), updated_at = now()
    where id = v.id;

  select id into v_latest from public.agency_verifications where agency_id = v.agency_id order by created_at desc limit 1;
  if v_latest <> v.id then
    return jsonb_build_object('changed', true, 'status', v_status, 'applied_to_agency', false);
  end if;

  select verification_status, manager_id into v_before, v_manager from public.agencies where id = v.agency_id for update;
  update public.agencies
    set verification_status = v_status,
        verified_at = case when v_status = 'approved' then now() when v_status = 'declined' then null else verified_at end
    where id = v.agency_id;

  if v_status is distinct from v_before and v_status in ('approved', 'declined', 'in_review') and v_manager is not null then
    perform private.notify(v_manager, 'verification',
      case v_status
        when 'approved' then 'Your agency is verified'
        when 'declined' then 'Agency verification unsuccessful'
        else 'Agency verification under review' end,
      case v_status
        when 'approved' then 'Your agency''s business verification is confirmed.'
        when 'declined' then 'We couldn''t verify your agency. Please contact support.'
        else 'Our team is reviewing your agency''s documents.' end,
      jsonb_build_object('session_id', p_session_id));
  end if;
  perform private.audit('agency_verification_' || v_status, 'agency', v.agency_id::text,
    jsonb_build_object('session_id', p_session_id, 'provider_status', p_provider_status), 'system');
  return jsonb_build_object('changed', true, 'status', v_status, 'applied_to_agency', true);
end $$;

alter table public.agency_verifications enable row level security;
revoke all on public.agency_verifications from anon, authenticated;
grant select on public.agency_verifications to authenticated;
create policy "own agency verifications" on public.agency_verifications for select to authenticated
  using (agency_id in (select agency_id from public.agency_members where user_id = public.requesting_user_id() and member_role = 'admin')
         or exists (select 1 from public.agencies a where a.id = agency_id and a.manager_id = public.requesting_user_id())
         or public.is_platform_admin());

revoke execute on function public.internal_start_agency_verification(uuid, text) from public, anon, authenticated;
revoke execute on function public.internal_apply_agency_verification(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.internal_start_agency_verification(uuid, text) to service_role;
grant execute on function public.internal_apply_agency_verification(text, text, jsonb) to service_role;
