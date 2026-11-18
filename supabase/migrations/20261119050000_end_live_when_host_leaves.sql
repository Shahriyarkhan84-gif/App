-- Owner, 19 Nov 2026: "once you off the app your live room will directly off". When the host's own
-- connection leaves LiveKit (app closed or swiped away, or the connection gone for good), the live
-- ends at once instead of showing viewers "The live is paused" until the room times out.
-- A reconnect replaces the old connection: LiveKit then reports the new join and the old leave
-- together, so a leave within 5 seconds of a host join is not treated as the host going off.

alter table public.streams add column if not exists host_last_joined_at timestamptz;

create or replace function public.internal_viewer_event(p_livekit_room text, p_user text, p_joined boolean, p_count int)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_room public.rooms; v_count int; v_last timestamptz;
begin
  if p_joined then perform private.end_unconnected_lives(); end if;
  select * into v_room from public.rooms where livekit_room = p_livekit_room;
  if not found or v_room.status <> 'live' then return; end if;
  if p_user is not null and p_user = v_room.host_id then
    if p_joined then
      update public.streams set host_connected_at = coalesce(host_connected_at, now()), host_last_joined_at = now()
        where id = v_room.current_stream_id;
    else
      select host_last_joined_at into v_last from public.streams where id = v_room.current_stream_id;
      if v_last is null or v_last < now() - interval '5 seconds' then
        perform private.end_stream(v_room.id);
        perform private.audit('live_ended_host_left', 'room', v_room.id::text);
        return;
      end if;
    end if;
  end if;
  if p_user is not null and p_user <> v_room.host_id and exists (select 1 from public.profiles where id = p_user) then
    if p_joined then
      insert into public.viewers (stream_id, user_id) values (v_room.current_stream_id, p_user)
        on conflict (stream_id, user_id) do update set left_at = null;
    else
      update public.viewers set left_at = now() where stream_id = v_room.current_stream_id and user_id = p_user;
      delete from public.room_seats where room_id = v_room.id and user_id = p_user and created_at < now() - interval '20 seconds';
      delete from public.seat_requests where room_id = v_room.id and user_id = p_user;
    end if;
  end if;
  select count(*) into v_count from public.viewers
    where stream_id = v_room.current_stream_id and left_at is null and user_id <> v_room.host_id;
  if v_room.viewer_count is distinct from v_count then
    update public.rooms set viewer_count = v_count
      where id = (select id from public.rooms where id = v_room.id for update skip locked)
        and viewer_count is distinct from v_count;
  end if;
  update public.streams set peak_viewers = v_count
    where id = (select id from public.streams where id = v_room.current_stream_id and peak_viewers < v_count for update skip locked)
      and peak_viewers < v_count;
  -- Guests who left during their seat's 20-second grace and have stayed away for 20 seconds.
  delete from public.room_seats s
    where s.room_id = v_room.id and s.created_at < now() - interval '20 seconds'
      and exists (select 1 from public.viewers v
                  where v.stream_id = v_room.current_stream_id and v.user_id = s.user_id
                    and v.left_at is not null and v.left_at < now() - interval '20 seconds');
end $$;
