-- Room system lines in chat (owner, 13 Nov): "<name> joined", "<name> has been muted by <name>",
-- "<name> has been kicked by <name>". Written only by the server (triggers on viewers and room_bans),
-- so nobody can fake them. Joins are written at most once per person per room every 5 minutes.

alter table public.messages add column if not exists kind text not null default 'chat';
alter table public.messages drop constraint if exists messages_kind_check;
alter table public.messages add constraint messages_kind_check check (kind in ('chat', 'system'));

create or replace function private.person_name(p_user text)
returns text language sql stable security definer set search_path = ''
as $$ select coalesce(nullif(btrim(display_name), ''), username, 'Someone') from public.profiles where id = p_user $$;
revoke all on function private.person_name(text) from public;

create or replace function private.room_system_message(p_room uuid, p_user text, p_body text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.messages (room_id, stream_id, sender_id, body, kind)
  select r.id, r.current_stream_id, p_user, left(p_body, 300), 'system' from public.rooms r where r.id = p_room;
end $$;
revoke all on function private.room_system_message(uuid, text, text) from public;

create or replace function private.viewer_joined_message()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_room uuid;
begin
  if new.left_at is not null or (tg_op = 'UPDATE' and old.left_at is null) then return new; end if;
  select room_id into v_room from public.streams where id = new.stream_id;
  if v_room is null then return new; end if;
  if exists (select 1 from public.messages where room_id = v_room and sender_id = new.user_id and kind = 'system'
               and body like '% joined' and created_at > now() - interval '5 minutes') then
    return new;
  end if;
  perform private.room_system_message(v_room, new.user_id, coalesce(private.person_name(new.user_id), 'Someone') || ' joined');
  return new;
end $$;
drop trigger if exists viewers_joined_message on public.viewers;
create trigger viewers_joined_message after insert or update of left_at on public.viewers
  for each row execute function private.viewer_joined_message();

create or replace function private.room_ban_message()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.kind not in ('mute', 'kick') then return new; end if;
  perform private.room_system_message(new.room_id, new.user_id,
    coalesce(private.person_name(new.user_id), 'Someone') || ' has been ' || case new.kind when 'mute' then 'muted' else 'kicked' end
    || ' by ' || coalesce(private.person_name(new.created_by), 'a moderator'));
  return new;
end $$;
drop trigger if exists room_bans_message on public.room_bans;
create trigger room_bans_message after insert or update on public.room_bans
  for each row execute function private.room_ban_message();
