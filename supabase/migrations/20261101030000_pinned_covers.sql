-- Home shows up to 25 pinned real IDs (was 20 verified ones), each on a cover picture. The owner
-- can pin any active account (not deleted, banned or restricted); the owner's verified tick is no
-- longer needed, and removing it no longer unpins. The owner picks a
-- cover from Zynalive's own set (drawn for the app, no third-party images; the files ship in the
-- app under assets/covers); with none picked, the app uses the person's own cover photo, then a
-- cover chosen from their ID. Only the cover's name is stored.

alter table public.pinned_profiles add column if not exists cover text;
alter table public.pinned_profiles drop constraint if exists pinned_profiles_cover_check;
alter table public.pinned_profiles add constraint pinned_profiles_cover_check check (cover is null or cover ~ '^[a-z0-9-]{1,40}$');
grant select (cover) on public.pinned_profiles to anon, authenticated;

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
        where pp.user_id <> p_user and p.deleted_at is null) >= 25 then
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

-- Owner picks the Home cover for a pinned ID (null = automatic).
create or replace function public.set_pinned_cover(p_user text, p_cover text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_cover is not null and p_cover !~ '^[a-z0-9-]{1,40}$' then raise exception 'invalid_cover'; end if;
  update public.pinned_profiles set cover = p_cover where user_id = p_user;
  if not found then raise exception 'not_pinned'; end if;
  perform private.audit('pinned_cover', 'user', p_user, jsonb_build_object('cover', p_cover));
end $$;
revoke all on function public.set_pinned_cover(text, text) from public, anon;
grant execute on function public.set_pinned_cover(text, text) to authenticated;

-- The owner's tick is separate from Home pins now: removing it keeps the pin.
create or replace function public.set_profile_verified(p_user text, p_verified boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  update public.profiles set owner_verified_at = case when p_verified then coalesce(owner_verified_at, now()) end
    where id = p_user and deleted_at is null;
  if not found then raise exception 'user_not_found'; end if;
  perform private.audit(case when p_verified then 'profile_verified' else 'profile_unverified' end, 'user', p_user);
end $$;
