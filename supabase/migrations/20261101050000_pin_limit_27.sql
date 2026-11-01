-- Home's Featured row holds 27 pins: all 25 Zynalive Official accounts plus two real IDs. Real
-- people still rank first and live hosts push official cards out (see PinnedProfiles.tsx).

create or replace function public.set_profile_pinned(p_user text, p_pinned boolean, p_position int default 0)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_pinned then
    if not exists (select 1 from public.profiles where id = p_user and deleted_at is null) then raise exception 'user_not_found'; end if;
    if public.user_status(p_user) <> 'active' then raise exception 'account_restricted'; end if;
    -- Only pins that actually show on Home count towards the limit.
    if (select count(*) from public.pinned_profiles pp join public.profiles p on p.id = pp.user_id
        where pp.user_id <> p_user and p.deleted_at is null) >= 27 then
      raise exception 'pin_limit';
    end if;
    insert into public.pinned_profiles (user_id, position, pinned_by) values (p_user, coalesce(p_position, 0), public.requesting_user_id())
      on conflict (user_id) do update set position = excluded.position;
  else
    delete from public.pinned_profiles where user_id = p_user;
  end if;
  perform private.audit(case when p_pinned then 'profile_pinned' else 'profile_unpinned' end, 'user', p_user,
    jsonb_build_object('position', p_position));
end $$;
