-- Home (src/app/(tabs)/index.tsx) used to hold three unfiltered postgres_changes subscriptions --
-- every room's status, every stream insert, every gift insert -- on every phone with Home open.
-- Realtime's WAL-decode cost scales with (subscribers) x (rows matching the table, regardless of
-- any client-side filter): confirmed in production, this one query was 55% of all database time
-- at a few dozen rows total. It gets worse, not better, as concurrent users grow -- the classic
-- "fine today, falls over on a busy evening" shape.
--
-- Fix: these three events become one small Broadcast-from-Database message on a public, shared
-- 'home-feed' topic (rooms/streams/gifts are already selectable by anyone -- 'rooms public',
-- 'streams public', 'gifts public' in 20260924040000_access.sql -- so broadcasting a summary of
-- the same rows exposes nothing new). One trigger write replaces N subscribers' worth of WAL
-- filtering. Every other postgres_changes subscription in the app (ChatPanel, GiftSheet, PkBattle,
-- LiveGuest, ...) is already scoped to one room/user via its filter and is untouched.

create or replace function private.broadcast_home_room_offline()
returns trigger language plpgsql
as $$
begin
  if old.status = 'live' and new.status <> 'live' then
    perform realtime.send(jsonb_build_object('id', new.id), 'room_offline', 'home-feed', false);
  end if;
  return new;
end $$;

drop trigger if exists home_feed_room_offline on public.rooms;
create trigger home_feed_room_offline after update on public.rooms
  for each row execute function private.broadcast_home_room_offline();

create or replace function private.broadcast_home_stream_started()
returns trigger language plpgsql
as $$
begin
  perform realtime.send(jsonb_build_object('room_id', new.room_id), 'stream_started', 'home-feed', false);
  return new;
end $$;

drop trigger if exists home_feed_stream_started on public.streams;
create trigger home_feed_stream_started after insert on public.streams
  for each row execute function private.broadcast_home_stream_started();

create or replace function private.broadcast_home_gift()
returns trigger language plpgsql
as $$
begin
  perform realtime.send(jsonb_build_object('room_id', new.room_id), 'gift', 'home-feed', false);
  return new;
end $$;

drop trigger if exists home_feed_gift on public.gifts;
create trigger home_feed_gift after insert on public.gifts
  for each row execute function private.broadcast_home_gift();
