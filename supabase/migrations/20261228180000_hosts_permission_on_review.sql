-- Owner's bug list, 28 Dec 2026, item 6: admins without the Hosts permission could still approve
-- or decline host applications -- review_host_application only ever checked is_platform_admin(),
-- never has_admin_permission('hosts'), unlike every other RPC behind the five permission-toggle
-- sections (20261226234500_enforce_admin_permissions.sql covered admin_set_host_status and the
-- live-room actions, but this one was missed). The "own or admin applications" RLS policy on
-- host_applications has the same gap -- a demoted admin could still read every applicant's CNIC
-- and application history -- so it's tightened the same way reports/support_tickets were.
create or replace function public.review_host_application(p_id uuid, p_approve boolean, p_note text default null)
returns public.host_applications language plpgsql security definer set search_path = ''
as $$
declare v public.host_applications;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not public.has_admin_permission('hosts') then raise exception 'forbidden'; end if;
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

drop policy if exists "own or admin applications" on public.host_applications;
create policy "own or admin applications" on public.host_applications for select to authenticated
  using (user_id = public.requesting_user_id()
    or (public.is_platform_admin() and public.has_admin_permission('hosts')));
