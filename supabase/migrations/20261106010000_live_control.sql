-- Live control (Figma "Host features · C Control panel", picked 6 Nov 2026): the host's live goal and
-- pinned message (shown to viewers), live stats with top gifters, and room managers by ID.
-- Writes only through the RPCs below; viewers read the goal and pin through room_live_extras.

alter table public.rooms add column if not exists pinned_message text;
alter table public.rooms add column if not exists goal_label text;
alter table public.rooms add column if not exists goal_target bigint;
alter table public.rooms add column if not exists goal_started_at timestamptz;
alter table public.rooms drop constraint if exists rooms_pinned_message_check;
alter table public.rooms add constraint rooms_pinned_message_check check (pinned_message is null or char_length(pinned_message) between 1 and 120);
alter table public.rooms drop constraint if exists rooms_goal_check;
alter table public.rooms add constraint rooms_goal_check check (
  (goal_target is null and goal_label is null and goal_started_at is null)
  or (goal_target between 1 and 1000000000 and char_length(goal_label) between 1 and 40 and goal_started_at is not null));
-- Clients have no write access to rooms; these columns change only through the functions below.

-- Host: pin one message (word-filtered), or clear it with null / ''.
create or replace function public.set_room_pin(p_text text)
returns text language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_text text := nullif(btrim(coalesce(p_text, '')), '');
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.rooms where host_id = uid) then raise exception 'not_a_host'; end if;
  if v_text is not null and char_length(v_text) > 120 then raise exception 'invalid_text'; end if;
  if v_text is not null then v_text := private.filter_text(v_text); end if;
  update public.rooms set pinned_message = v_text where host_id = uid;
  return v_text;
end $$;

-- Host: start a gift goal (counts gifts from now), or clear it with a null target.
create or replace function public.set_room_goal(p_label text, p_target bigint)
returns void language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_label text := nullif(btrim(coalesce(p_label, '')), '');
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.rooms where host_id = uid) then raise exception 'not_a_host'; end if;
  if p_target is null then
    update public.rooms set goal_label = null, goal_target = null, goal_started_at = null where host_id = uid;
    return;
  end if;
  if p_target < 1 or p_target > 1000000000 then raise exception 'invalid_amount'; end if;
  if v_label is null or char_length(v_label) > 40 then raise exception 'invalid_text'; end if;
  update public.rooms set goal_label = private.filter_text(v_label), goal_target = p_target, goal_started_at = now() where host_id = uid;
end $$;

-- Anyone signed in, in the room: the pinned message and the goal with its progress (diamonds gifted since it started).
create or replace function public.room_live_extras(p_room uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare r public.rooms;
begin
  if public.requesting_user_id() is null then raise exception 'not_authenticated'; end if;
  select * into r from public.rooms where id = p_room;
  if not found then return null; end if;
  return jsonb_build_object(
    'pinned_message', r.pinned_message,
    'goal', case when r.goal_target is null then null else jsonb_build_object(
      'label', r.goal_label, 'target', r.goal_target,
      'progress', coalesce((select sum(g.coins_total) from public.gifts g where g.room_id = r.id and g.created_at >= r.goal_started_at), 0)) end);
end $$;

-- Host: numbers for the current live and its top gifters (up to 50).
create or replace function public.host_live_stats()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); r public.rooms; s public.streams;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  select * into r from public.rooms where host_id = uid;
  if not found then raise exception 'not_a_host'; end if;
  select * into s from public.streams where id = r.current_stream_id;
  if s.id is null then
    return jsonb_build_object('live', false, 'viewers', 0, 'peak', 0, 'new_fans', 0, 'gifts', 0, 'beans', 0, 'started_at', null, 'top', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'live', r.status = 'live',
    'viewers', r.viewer_count,
    'peak', greatest(s.peak_viewers, r.viewer_count),
    'started_at', s.started_at,
    'new_fans', (select count(*) from public.follows where followee_id = uid and created_at >= s.started_at),
    'gifts', (select count(*) from public.gifts where stream_id = s.id),
    'beans', coalesce((select sum(host_share) from public.gifts where stream_id = s.id), 0),
    'top', coalesce((
      select jsonb_agg(row_to_json(t) order by t.diamonds desc)
        from (select g.sender_id as user_id, p.display_name, p.username, p.avatar_url, p.user_number, sum(g.coins_total) as diamonds
                from public.gifts g join public.profiles p on p.id = g.sender_id
               where g.stream_id = s.id and p.deleted_at is null
               group by g.sender_id, p.display_name, p.username, p.avatar_url, p.user_number
               order by sum(g.coins_total) desc limit 50) t), '[]'::jsonb));
end $$;

-- Host: their room managers (room admins).
create or replace function public.my_room_admins()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_room uuid;
begin
  select id into v_room from public.rooms where host_id = uid;
  if v_room is null then raise exception 'not_a_host'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', p.id, 'display_name', p.display_name, 'username', p.username,
                                                        'avatar_url', p.avatar_url, 'user_number', p.user_number) order by a.created_at)
                     from public.room_admins a join public.profiles p on p.id = a.user_id
                    where a.room_id = v_room and p.deleted_at is null), '[]'::jsonb);
end $$;

-- Host: add or remove a manager by their 8-digit ID (same rules as set_room_admin: followers only, max 5).
create or replace function public.set_room_admin_by_number(p_user_number bigint, p_enabled boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_user text;
begin
  select id into v_user from public.profiles where user_number = p_user_number and deleted_at is null;
  if v_user is null then raise exception 'user_not_found'; end if;
  perform public.set_room_admin(v_user, p_enabled);
end $$;

revoke all on function public.set_room_pin(text), public.set_room_goal(text, bigint), public.room_live_extras(uuid),
  public.host_live_stats(), public.my_room_admins(), public.set_room_admin_by_number(bigint, boolean) from public, anon;
grant execute on function public.set_room_pin(text), public.set_room_goal(text, bigint), public.room_live_extras(uuid),
  public.host_live_stats(), public.my_room_admins(), public.set_room_admin_by_number(bigint, boolean) to authenticated;
