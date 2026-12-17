-- Owner's architecture spec (17 Dec 2026): ID verification gates becoming a HOST, not just earning.
-- Until now `become_host()`/`ensure_host()` granted the HOST role and a hosts row to anyone, with
-- `host_verification.required_to_go_live` (live: false) the only thing standing between an
-- unverified host and the camera. Turning that setting on alone would have been an immediate,
-- blanket cutoff for every host already streaming unverified today — the owner asked instead for
-- new hosts to need verification while existing ones keep streaming (`hosts.grandfathered`).
--
-- IMPORTANT: several of these functions had already been edited directly on the live database
-- (not through a migration) since the migration files that first created them — same as the
-- required_to_go_live setting below. Every function body here was copied from what is actually
-- running live (pg_get_functiondef), not from the migration history, so this migration doesn't
-- silently roll anything back (e.g. internal_submit_host_application's CNIC-reuse and liveness
-- checks, and go_live's follower notifications, are preserved).
--
-- What changes:
--  - `hosts.grandfathered`: true for every host that exists before this migration, false for every
--    new one. `go_live()` and the client's `needsVerification` check (create.tsx) both skip the
--    verification requirement for a grandfathered host, so nobody currently live is cut off.
--  - `host_verification.required_to_go_live` is left OFF (false) here on purpose. `create.tsx` reads
--    that setting directly and every client already installed (APKs out in the world, the current
--    web deploy) has no idea `grandfathered` exists — flipping it now would show every existing
--    unverified host the verification wall the moment this migration runs, before a client that
--    knows how to exempt them has shipped. The gate doesn't need it: `become_host()` below already
--    blocks a brand-new host without an approved application, and that's the only other place
--    (besides `internal_submit_host_application`, also fixed below) that ever grants the HOST role.
--    Flip it later, once the updated client has shipped, if the owner still wants go_live()'s
--    extra belt-and-suspenders check active for grandfathered/approved hosts too.
--  - `become_host()`: a user with no hosts row yet (never submitted ID, never streamed before) now
--    needs an approved `host_applications` row first, or it raises `verification_required`. A user
--    who already has a hosts row (grandfathered, or already approved) is unaffected — `ensure_host`
--    stays idempotent for them, same as before. Gated by a new `required_to_become_host` key in the
--    same `host_verification` setting (defaults to required, like `required_to_go_live`/`_withdraw`,
--    via the same `private.host_verification_required` helper) so the owner can switch it off too.
--  - `internal_submit_host_application()` had a pre-existing bug: it called `ensure_host` (granting
--    HOST) before the application's status was even computed, so a declined or in-review applicant
--    still became a host. Fixed: `ensure_host` now runs only when the application is approved.
--  - `review_host_application()`: an application that was `in_review` at submission (so `ensure_host`
--    didn't run then) must grant host access when a human later approves it — added here.

alter table public.hosts add column grandfathered boolean not null default false;
update public.hosts set grandfathered = true;

create or replace function public.become_host()
returns public.hosts language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v public.hosts;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
  -- Gate itself (not just go_live/withdraw) is togglable the same way, same default-true helper;
  -- an existing hosts row (grandfathered, or already applied) is never re-gated.
  if private.host_verification_required('become_host')
     and not exists (select 1 from public.hosts where user_id = uid)
     and not exists (select 1 from public.host_applications where user_id = uid and status = 'approved') then
    raise exception 'verification_required';
  end if;
  perform private.ensure_host(uid);
  select * into v from public.hosts where user_id = uid;
  return v;
end $$;

create or replace function public.internal_submit_host_application(
  p_user text, p_full_name text, p_phone text, p_cnic_last4 text, p_agency_code text,
  p_id_status text, p_face_status text, p_face_score int, p_cnic_match boolean, p_name_match boolean,
  p_age int, p_id_request text, p_face_request text, p_liveness_status text default null, p_cnic_hash text default null
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_agency uuid;
  v_status text;
  v_reasons text[] := '{}';
  v_app public.host_applications;
  v_reused boolean := false;
begin
  if public.user_status(p_user) <> 'active' then raise exception 'account_restricted'; end if;
  if exists (select 1 from public.hosts where user_id = p_user and verification_status = 'approved') then
    raise exception 'already_verified';
  end if;

  if nullif(trim(p_agency_code), '') is null then raise exception 'agency_code_required'; end if;
  select id into v_agency from public.agencies where code = trim(p_agency_code) and status = 'active';
  if v_agency is null then raise exception 'invalid_agency_code'; end if;
  -- One person, one host account: a CNIC already used by another account's approved (or pending)
  -- application never auto-approves.
  if p_cnic_hash is not null then
    select exists (select 1 from public.host_applications where cnic_hash = p_cnic_hash and user_id <> p_user
                   and status in ('approved', 'in_review')) into v_reused;
  end if;

  if (p_age is not null and p_age < 18) or p_id_status = 'Declined' or p_face_status = 'Declined' then
    -- Hard fails.
    v_status := 'declined';
    if p_age is not null and p_age < 18 then v_reasons := array_append(v_reasons, 'underage'); end if;
    if p_id_status = 'Declined' then v_reasons := array_append(v_reasons, 'id_declined'); end if;
    if p_face_status = 'Declined' then v_reasons := array_append(v_reasons, 'face_mismatch'); end if;
  elsif p_id_status = 'Approved' and p_face_status = 'Approved' and p_age is not null
        and p_liveness_status = 'Approved' and not v_reused
        and coalesce((private.setting('host_verification') ->> 'auto_approve')::boolean, false) then
    -- Verified by Didit (document, face match and a live person) and the owner turned on auto-approval.
    v_status := 'approved';
  elsif p_id_status = 'Approved' and p_face_status = 'Approved' and p_age is not null then
    -- Everything matched, but a person approves: auto-approval is off, or liveness wasn't confirmed
    -- (a printed or on-screen photo, or the check couldn't run).
    v_status := 'in_review';
    v_reasons := array_append(v_reasons, case
      when v_reused then 'cnic_reused'
      when p_liveness_status is null then 'liveness_not_checked'
      when p_liveness_status = 'Approved' then 'manual_review'
      else 'liveness_failed' end);
  else
    -- Didit hasn't reached a decision (or the age couldn't be read): a person decides.
    v_status := 'in_review';
    if p_id_status is distinct from 'Approved' then v_reasons := array_append(v_reasons, 'id_needs_review'); end if;
    if p_face_status is distinct from 'Approved' then v_reasons := array_append(v_reasons, 'face_needs_review'); end if;
    if p_age is null then v_reasons := array_append(v_reasons, 'age_unknown'); end if;
    if p_liveness_status is distinct from 'Approved' then v_reasons := array_append(v_reasons, 'liveness_failed'); end if;
    if v_reused then v_reasons := array_append(v_reasons, 'cnic_reused'); end if;
  end if;
  -- Notes only; never block approval.
  if p_cnic_match is not true then v_reasons := array_append(v_reasons, 'cnic_mismatch'); end if;
  if p_name_match is not true then v_reasons := array_append(v_reasons, 'name_mismatch'); end if;

  -- Only an approved result grants host access now; in_review/declined wait (review_host_application
  -- grants it if a human later approves). Previously this ran unconditionally, before v_status was
  -- even computed, so a declined or in_review applicant still became a host.
  if v_status = 'approved' then perform private.ensure_host(p_user); end if;

  insert into public.host_applications (user_id, full_name, phone, cnic_last4, agency_code, agency_id, id_status, face_status,
    face_score, cnic_match, name_match, age, status, reasons, didit_id_request, didit_face_request, liveness_status, cnic_hash)
  values (p_user, trim(p_full_name), p_phone, p_cnic_last4, trim(p_agency_code), v_agency, p_id_status, p_face_status,
    p_face_score, p_cnic_match, p_name_match, p_age, v_status, v_reasons, p_id_request, p_face_request, p_liveness_status, p_cnic_hash)
  returning * into v_app;

  perform private.apply_host_decision(v_app);
  perform private.audit('host_application_' || v_status, 'user', p_user,
    jsonb_build_object('application_id', v_app.id, 'reasons', v_reasons), 'system');
  return jsonb_build_object('id', v_app.id, 'status', v_status, 'reasons', v_reasons);
end $$;

create or replace function public.review_host_application(p_id uuid, p_approve boolean, p_note text default null)
returns public.host_applications language plpgsql security definer set search_path = ''
as $$
declare v public.host_applications;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  select * into v from public.host_applications where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if v.status <> 'in_review' then raise exception 'already_reviewed'; end if;
  -- Only the user's latest application can change their host status.
  if exists (select 1 from public.host_applications where user_id = v.user_id and created_at > v.created_at) then
    raise exception 'superseded';
  end if;

  update public.host_applications
    set status = case when p_approve then 'approved' else 'declined' end,
        reviewed_by = public.requesting_user_id(), review_note = left(p_note, 500), reviewed_at = now()
    where id = p_id returning * into v;

  -- An in_review application never called ensure_host at submission time; grant host access now.
  if p_approve then perform private.ensure_host(v.user_id); end if;
  perform private.apply_host_decision(v);
  perform private.audit('host_application_' || v.status, 'user', v.user_id,
    jsonb_build_object('application_id', v.id, 'note', p_note));
  return v;
end $$;

-- go_live(): copied from the function as it actually runs live today (someone had edited it
-- directly on the database, same as the required_to_go_live setting — no migration file matched
-- its current body), with only the grandfathered exemption added to its existing verification check.
create or replace function public.go_live(p_title text, p_category text default 'chat')
returns public.rooms language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_room public.rooms; v_stream uuid;
begin
  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
  select * into v_room from public.rooms where host_id = uid for update;
  if not found or not exists (select 1 from public.hosts where user_id = uid and status = 'active') then
    raise exception 'not_a_host';
  end if;
  if private.host_verification_required('go_live')
     and not exists (select 1 from public.hosts where user_id = uid and grandfathered)
     and (select verification_status from public.hosts where user_id = uid) <> 'approved' then
    raise exception 'verification_required';
  end if;
  if v_room.status = 'live' then return v_room; end if;
  if nullif(v_room.cover_url, '') is null then raise exception 'cover_required'; end if;
  insert into public.streams (room_id, host_id, title) values (v_room.id, uid, coalesce(nullif(trim(p_title), ''), 'Live now'))
    returning id into v_stream;
  update public.rooms set status = 'live', title = coalesce(nullif(trim(p_title), ''), 'Live now'),
    category = p_category, current_stream_id = v_stream, viewer_count = 0, updated_at = now()
    where id = v_room.id returning * into v_room;
  insert into public.notifications (user_id, type, title, body, data)
    select f.follower_id, 'live', coalesce(p.display_name, p.username, 'A host you follow') || ' is live',
           v_room.title, jsonb_build_object('room_id', v_room.id)
    from public.follows f join public.profiles p on p.id = uid
    where f.followee_id = uid;
  return v_room;
end $$;
