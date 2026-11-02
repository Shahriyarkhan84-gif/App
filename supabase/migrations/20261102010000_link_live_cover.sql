-- The Go Live cover follows the profile cover photo. The front photo of the profile gallery
-- (profile_photos, lowest position) is the room's cover_url; with no gallery photos the profile
-- picture is used. Changing the profile cover (add, reorder, remove) or the profile picture updates
-- the room, and choosing a cover on the Go Live screen (set_room_cover) also puts it at the front of
-- the gallery, so the two never differ.

-- The cover a user's room should show: front gallery photo, else profile picture, else none.
create or replace function private.profile_cover_url(p_user text)
returns text language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select url from public.profile_photos where user_id = p_user order by position, id limit 1),
    (select nullif(avatar_url, '') from public.profiles where id = p_user))
$$;

create or replace function private.sync_room_cover(p_user text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_url text := private.profile_cover_url(p_user);
begin
  if v_url is not null then
    update public.rooms set cover_url = v_url, updated_at = now()
      where host_id = p_user and cover_url is distinct from v_url;
  end if;
end $$;

create or replace function private.profile_photos_sync_cover()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform private.sync_room_cover(coalesce(new.user_id, old.user_id));
  return null;
end $$;
drop trigger if exists profile_photos_sync_cover on public.profile_photos;
create trigger profile_photos_sync_cover after insert or update or delete on public.profile_photos
  for each row execute function private.profile_photos_sync_cover();

create or replace function private.avatar_sync_cover()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.avatar_url is distinct from old.avatar_url
     and not exists (select 1 from public.profile_photos where user_id = new.id) then
    perform private.sync_room_cover(new.id);
  end if;
  return null;
end $$;
drop trigger if exists profiles_avatar_sync_cover on public.profiles;
create trigger profiles_avatar_sync_cover after update of avatar_url on public.profiles
  for each row execute function private.avatar_sync_cover();

-- A new room starts with the profile cover.
create or replace function private.room_initial_cover()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if nullif(new.cover_url, '') is null then new.cover_url := private.profile_cover_url(new.host_id); end if;
  return new;
end $$;
drop trigger if exists rooms_initial_cover on public.rooms;
create trigger rooms_initial_cover before insert on public.rooms
  for each row execute function private.room_initial_cover();

revoke all on function private.profile_cover_url(text), private.sync_room_cover(text), private.profile_photos_sync_cover(),
  private.avatar_sync_cover(), private.room_initial_cover() from public, anon, authenticated;

-- Go Live cover picker: also becomes the profile cover (front of the gallery; at the 6-photo limit
-- the last photo makes room).
create or replace function public.set_room_cover(p_path text)
returns public.rooms language plpgsql security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_base text := private.setting('media') ->> 'covers_base';
  v_exists boolean := true;
  v_room public.rooms;
  v_url text;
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
  v_url := rtrim(v_base, '/') || '/' || p_path;

  perform 1 from public.profiles where id = uid for update; -- one gallery change at a time
  if not exists (select 1 from public.profile_photos where user_id = uid and path = 'covers/' || p_path) then
    if (select count(*) from public.profile_photos where user_id = uid) >= 6 then
      delete from public.profile_photos where id = (select id from public.profile_photos where user_id = uid order by position desc, id desc limit 1);
    end if;
    update public.profile_photos set position = position + 1 where user_id = uid;
    insert into public.profile_photos (user_id, path, url, position) values (uid, 'covers/' || p_path, v_url, 0);
  else
    update public.profile_photos set position = case when path = 'covers/' || p_path then 0 else position + 1 end where user_id = uid;
  end if;

  update public.rooms set cover_url = v_url, updated_at = now() where host_id = uid returning * into v_room;
  if not found then raise exception 'not_a_host'; end if;
  return v_room;
end $$;
revoke execute on function public.set_room_cover(text) from public, anon;
grant execute on function public.set_room_cover(text) to authenticated;

-- Existing rooms take their owner's profile cover (or profile picture) now.
update public.rooms r set cover_url = c.url, updated_at = now()
  from (select host_id, private.profile_cover_url(host_id) as url from public.rooms) c
  where c.host_id = r.host_id and c.url is not null and r.cover_url is distinct from c.url;
