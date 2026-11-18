-- Owner, 19 Nov 2026: "when live paused, live timing will be automatically paused". Time a live spends
-- paused (no-face pause or the host's own pause) is not live time: the LIVE timer stops, and paused
-- time is left out of the summary, Creator Center hours, tasks and hosts.total_live_seconds.

alter table public.rooms add column if not exists host_paused_at timestamptz;
alter table public.streams add column if not exists paused_seconds int not null default 0 check (paused_seconds >= 0);

create or replace function public.set_live_paused(p_paused boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_room public.rooms;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  select * into v_room from public.rooms where host_id = uid for update;
  if not found then raise exception 'not_a_host'; end if;
  if v_room.status <> 'live' then raise exception 'not_live'; end if;
  if p_reason is not null and p_reason not in ('no_face', 'host') then raise exception 'invalid_reason'; end if;
  if v_room.host_paused = p_paused then return; end if;
  if p_paused then
    update public.rooms set host_paused = true, host_paused_at = now(), updated_at = now() where id = v_room.id;
    perform private.audit('live_paused', 'room', v_room.id::text, jsonb_build_object('reason', coalesce(p_reason, 'host')));
  else
    update public.streams set paused_seconds = paused_seconds + greatest(0, extract(epoch from (now() - coalesce(v_room.host_paused_at, now())))::int)
      where id = v_room.current_stream_id;
    update public.rooms set host_paused = false, host_paused_at = null, updated_at = now() where id = v_room.id;
  end if;
end $$;

-- A live that ends is never left paused for next time.
create or replace function private.unpause_on_offline()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.status <> 'live' then new.host_paused := false; new.host_paused_at := null; end if;
  return new;
end $$;

-- Ending a live: a pause still running counts as paused, and only unpaused time is added to the host.
create or replace function private.end_stream(p_room uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_room public.rooms; v_stream public.streams; v_battle public.pk_battles;
begin
  select * into v_room from public.rooms where id = p_room for update;
  if v_room.status <> 'live' then return; end if;
  for v_battle in
    select * from public.pk_battles where (room_a_id = p_room or room_b_id = p_room) and status in ('invited', 'live') for update
  loop
    if v_battle.status = 'live' then
      update public.pk_battles set status = 'ended', ended_at = now(),
        winner_room_id = case when score_a = score_b then null when score_a > score_b then room_a_id else room_b_id end
        where id = v_battle.id;
    else
      update public.pk_battles set status = 'cancelled', ended_at = now() where id = v_battle.id;
    end if;
    update public.rooms set current_battle_id = null
      where id in (v_battle.room_a_id, v_battle.room_b_id) and current_battle_id = v_battle.id;
  end loop;
  update public.streams set ended_at = now(),
      paused_seconds = paused_seconds + case when v_room.host_paused and v_room.host_paused_at is not null
        then greatest(0, extract(epoch from (now() - v_room.host_paused_at))::int) else 0 end
    where id = v_room.current_stream_id and ended_at is null
    returning * into v_stream;
  update public.rooms set status = 'offline', viewer_count = 0, current_battle_id = null, updated_at = now() where id = p_room;
  if v_stream.id is not null then
    update public.hosts set total_live_seconds = total_live_seconds
        + greatest(0, extract(epoch from (v_stream.ended_at - v_stream.started_at))::bigint - v_stream.paused_seconds)
      where user_id = v_stream.host_id;
    update public.viewers set left_at = now() where stream_id = v_stream.id and left_at is null;
    perform private.enqueue_ai_job('creator_assist', jsonb_build_object('stream_id', v_stream.id), 'creator_assist:' || v_stream.id);
  end if;
end $$;
