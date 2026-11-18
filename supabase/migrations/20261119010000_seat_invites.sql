-- Mini profile card, design D (owner, 19 Nov 2026): the host or a room admin can invite a viewer to join
-- the live as their guest, by voice or by video. The viewer accepts or declines; nothing happens without
-- their yes. Same guest seat (room_seats) as "Request to join live", same checks as approve_seat().

-- A guest seat is video by default (as before); a voice guest joins with the mic only.
alter table public.room_seats add column if not exists video boolean not null default true;

create table if not exists public.seat_invites (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id text not null references public.profiles(id) on delete cascade,
  video boolean not null,
  invited_by text not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
alter table public.seat_invites enable row level security;
revoke all on public.seat_invites from anon, authenticated;
grant select on public.seat_invites to authenticated;
-- Only the invited person sees their invite; writes go through the RPCs below.
drop policy if exists "own seat invites" on public.seat_invites;
create policy "own seat invites" on public.seat_invites for select to authenticated using (user_id = public.requesting_user_id());

-- An invite is good for 2 minutes.
create or replace function public.invite_to_seat(p_room uuid, p_user text, p_video boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_room public.rooms; v_kind text;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  select * into v_room from public.rooms where id = p_room for update;
  if not found or not private.can_moderate_room(v_room, uid) then raise exception 'forbidden'; end if;
  if v_room.status <> 'live' then raise exception 'not_a_party'; end if;
  if v_room.mode = 'live' and v_room.current_battle_id is not null then raise exception 'in_pk_battle'; end if;
  if p_user is null or p_user = v_room.host_id or p_user = uid then raise exception 'cannot_invite'; end if;
  if public.user_status(p_user) <> 'active' then raise exception 'account_restricted'; end if;
  select kind into v_kind from public.room_bans where room_id = p_room and user_id = p_user and kind in ('mute', 'kick', 'block')
    and (expires_at is null or expires_at > now()) order by (kind = 'mute') limit 1;
  if v_kind = 'mute' then raise exception 'muted_in_room'; elsif v_kind is not null then raise exception 'banned_from_room'; end if;
  if exists (select 1 from public.room_seats where room_id = p_room and user_id = p_user) then raise exception 'already_seated'; end if;
  if (select count(*) from public.room_seats where room_id = p_room) >= private.party_capacity(v_room.mode) then raise exception 'seats_full'; end if;
  insert into public.seat_invites (room_id, user_id, video, invited_by) values (p_room, p_user, coalesce(p_video, true), uid)
    on conflict (room_id, user_id) do update set video = excluded.video, invited_by = excluded.invited_by, created_at = now();
  perform private.notify(p_user, 'seat_invite', 'Invited to join the live',
    case when coalesce(p_video, true) then 'The host invited you to join by video.' else 'The host invited you to join by voice.' end,
    jsonb_build_object('room_id', p_room, 'video', coalesce(p_video, true)));
  perform private.audit('seat_invited', 'user', p_user, jsonb_build_object('room', p_room, 'video', coalesce(p_video, true)));
end $$;

-- The invited viewer says yes (takes a free guest seat) or no. Returns the seat number, or null for no.
create or replace function public.respond_seat_invite(p_room uuid, p_accept boolean)
returns smallint language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_inv public.seat_invites; v_room public.rooms; v_seat smallint; v_kind text;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  delete from public.seat_invites where room_id = p_room and user_id = uid returning * into v_inv;
  if not found or v_inv.created_at < now() - interval '2 minutes' then raise exception 'no_invite'; end if;
  if not coalesce(p_accept, false) then return null; end if;
  select * into v_room from public.rooms where id = p_room for update;
  if not found or v_room.status <> 'live' then raise exception 'not_a_party'; end if;
  if v_room.mode = 'live' and v_room.current_battle_id is not null then raise exception 'in_pk_battle'; end if;
  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
  select kind into v_kind from public.room_bans where room_id = p_room and user_id = uid and kind in ('mute', 'kick', 'block')
    and (expires_at is null or expires_at > now()) order by (kind = 'mute') limit 1;
  if v_kind = 'mute' then raise exception 'muted_in_room'; elsif v_kind is not null then raise exception 'banned_from_room'; end if;
  select seat into v_seat from public.room_seats where room_id = p_room and user_id = uid;
  if v_seat is not null then return v_seat; end if;
  select s into v_seat from generate_series(1, private.party_capacity(v_room.mode)) s
    where not exists (select 1 from public.room_seats where room_id = p_room and seat = s) order by s limit 1;
  if v_seat is null then raise exception 'seats_full'; end if;
  insert into public.room_seats (room_id, seat, user_id, video) values (p_room, v_seat, uid, v_inv.video);
  delete from public.seat_requests where room_id = p_room and user_id = uid;
  perform private.audit('seat_invite_accepted', 'user', uid, jsonb_build_object('room', p_room, 'seat', v_seat, 'video', v_inv.video));
  return v_seat;
end $$;

revoke all on function public.invite_to_seat(uuid, text, boolean), public.respond_seat_invite(uuid, boolean) from public, anon;
grant execute on function public.invite_to_seat(uuid, text, boolean), public.respond_seat_invite(uuid, boolean) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'seat_invites') then
    alter publication supabase_realtime add table public.seat_invites;
  end if;
end $$;
