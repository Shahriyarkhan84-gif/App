-- Live-room rules (owner, 19 Nov 2026):
--   Mute and Kick last until the live ends (no timer).
--   Block lasts until the host unblocks that person (Creator Center → Blocked in my live).
--   Chat stays for the whole live and starts empty on the next one (the app reads only the current
--   live's messages; rows are kept privately for reports and safety reviews).

-- Mute / kick / block no longer take minutes: mute and kick end with the live, block until unblocked.
create or replace function public.room_moderate(p_room uuid, p_target text, p_action text, p_minutes int default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_room public.rooms;
begin
  select * into v_room from public.rooms where id = p_room;
  if not found or not private.can_moderate_room(v_room, uid) then raise exception 'forbidden'; end if;
  if p_target = v_room.host_id then raise exception 'cannot_moderate_host'; end if;
  if uid <> v_room.host_id and exists (select 1 from public.room_admins where room_id = p_room and user_id = p_target) then
    raise exception 'cannot_moderate_admin';
  end if;

  if p_action in ('mute', 'kick', 'block') then
    insert into public.room_bans (room_id, user_id, kind, expires_at, created_by)
    values (p_room, p_target, p_action, null, uid)
    on conflict (room_id, user_id, kind) do update set expires_at = null, created_by = excluded.created_by;
  elsif p_action in ('unmute', 'unkick', 'unblock') then
    delete from public.room_bans where room_id = p_room and user_id = p_target
      and kind = case p_action when 'unmute' then 'mute' when 'unkick' then 'kick' else 'block' end;
  else
    raise exception 'invalid_action';
  end if;
  perform private.audit('room_' || p_action, 'user', p_target, jsonb_build_object('room', p_room));
end $$;

-- When the live ends: seats, requests and invites go, and so do mutes and kicks (blocks stay).
create or replace function private.clear_party_on_offline()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status <> 'live' and old.status = 'live' then
    delete from public.room_seats where room_id = new.id;
    delete from public.seat_requests where room_id = new.id;
    delete from public.seat_invites where room_id = new.id;
    delete from public.room_bans where room_id = new.id and kind in ('mute', 'kick');
  end if;
  return new;
end $$;
