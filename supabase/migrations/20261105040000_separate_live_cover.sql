-- Separate the live cover from the profile (owner's decision, 5 Nov 2026; reverses the linking in
-- 20261102010000_link_live_cover.sql). The Go Live cover now changes only the room's cover_url, which
-- Home's live cards show. Profile photos and the profile picture no longer change the live cover, and
-- picking a Go Live cover no longer adds it to the profile gallery. A brand-new room still starts with
-- the profile cover so it isn't blank (rooms_initial_cover stays).

drop trigger if exists profile_photos_sync_cover on public.profile_photos;
drop trigger if exists profiles_avatar_sync_cover on public.profiles;
drop function if exists private.profile_photos_sync_cover();
drop function if exists private.avatar_sync_cover();
drop function if exists private.sync_room_cover(text);

create or replace function public.set_room_cover(p_path text)
returns public.rooms language plpgsql security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_base text := private.setting('media') ->> 'covers_base';
  v_exists boolean := true;
  v_room public.rooms;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
  if not exists (select 1 from public.hosts where user_id = uid) then raise exception 'not_a_host'; end if;
  if p_path is null or split_part(p_path, '/', 1) <> uid or p_path !~ '^[^/]+/[A-Za-z0-9._-]{1,80}\.(jpg|jpeg|png|webp)$' then
    raise exception 'invalid_cover';
  end if;
  if v_base is null then raise exception 'not_configured'; end if;
  if to_regclass('storage.objects') is not null then
    execute 'select exists (select 1 from storage.objects where bucket_id = $1 and name = $2)' into v_exists using 'covers', p_path;
  end if;
  if not v_exists then raise exception 'invalid_cover'; end if;
  update public.rooms set cover_url = rtrim(v_base, '/') || '/' || p_path, updated_at = now() where host_id = uid returning * into v_room;
  if not found then raise exception 'not_a_host'; end if;
  return v_room;
end $$;
revoke execute on function public.set_room_cover(text) from public, anon;
grant execute on function public.set_room_cover(text) to authenticated;
