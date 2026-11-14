-- PK Setting (owner, 14 Nov): each host's own PK preferences, changed only through set_pk_settings().
--   duration_seconds: length of battles this host starts (3, 5 or 10 minutes)
--   random_region:    'any' or 'country' (Random PK only matches hosts from the same country)
--   recommend:        false hides this host from other hosts' PK suggestions and Random PK
-- Readable by signed-in users (other hosts' apps need `recommend`); nothing here is private.
create table if not exists public.pk_settings (
  user_id text primary key references public.profiles(id) on delete cascade,
  duration_seconds int not null default 180 check (duration_seconds in (180, 300, 600)),
  random_region text not null default 'any' check (random_region in ('any', 'country')),
  recommend boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.pk_settings enable row level security;
revoke all on public.pk_settings from anon, authenticated;
grant select on public.pk_settings to authenticated;
drop policy if exists "pk settings readable" on public.pk_settings;
create policy "pk settings readable" on public.pk_settings for select to authenticated using (true);

create or replace function public.set_pk_settings(p_duration_seconds int, p_random_region text, p_recommend boolean)
returns public.pk_settings language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v public.pk_settings;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.hosts where user_id = uid) then raise exception 'not_a_host'; end if;
  if p_duration_seconds not in (180, 300, 600) then raise exception 'invalid_duration'; end if;
  if p_random_region not in ('any', 'country') then raise exception 'invalid_region'; end if;
  insert into public.pk_settings (user_id, duration_seconds, random_region, recommend, updated_at)
  values (uid, p_duration_seconds, p_random_region, coalesce(p_recommend, true), now())
  on conflict (user_id) do update set duration_seconds = excluded.duration_seconds, random_region = excluded.random_region,
    recommend = excluded.recommend, updated_at = now()
  returning * into v;
  return v;
end $$;
revoke all on function public.set_pk_settings(int, text, boolean) from public, anon;
grant execute on function public.set_pk_settings(int, text, boolean) to authenticated;

-- A battle lasts as long as its challenger chose (PK Setting → Time).
create or replace function public.respond_pk_battle(p_battle_id uuid, p_accept boolean)
returns public.pk_battles language plpgsql security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v public.pk_battles;
  v_room_a public.rooms;
  v_room_b public.rooms;
  v_duration int;
  v_is_challenger boolean;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  select * into v from public.pk_battles where id = p_battle_id for update;
  if not found or v.status <> 'invited' then raise exception 'not_invitable'; end if;
  select * into v_room_a from public.rooms where id = v.room_a_id;
  select * into v_room_b from public.rooms where id = v.room_b_id;
  v_is_challenger := v_room_a.host_id = uid;
  if v_room_b.host_id <> uid and not v_is_challenger then raise exception 'forbidden'; end if;
  if v_is_challenger and p_accept then raise exception 'forbidden'; end if;

  if p_accept then
    if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
    if v_room_a.status <> 'live' or v_room_b.status <> 'live' then raise exception 'target_not_live'; end if;
    -- The challenger's own PK length (PK Setting) wins; otherwise the platform default.
    v_duration := coalesce((select duration_seconds from public.pk_settings where user_id = v_room_a.host_id),
                           (private.setting('pk_battle') ->> 'duration_seconds')::int, 180);
    update public.pk_battles set status = 'live', started_at = now(), ends_at = now() + make_interval(secs => v_duration)
      where id = p_battle_id returning * into v;
    perform private.notify(v_room_a.host_id, 'pk_battle_accepted', 'Battle accepted',
      'Your PK battle is live.', jsonb_build_object('battle_id', v.id));
  else
    update public.pk_battles set status = case when v_is_challenger then 'cancelled' else 'declined' end
      where id = p_battle_id returning * into v;
    update public.rooms set current_battle_id = null where id in (v.room_a_id, v.room_b_id);
    perform private.notify(case when v_is_challenger then v_room_b.host_id else v_room_a.host_id end,
      'pk_battle_' || v.status, initcap(v.status) || ' battle', null, jsonb_build_object('battle_id', v.id));
  end if;
  perform private.audit('pk_battle_' || v.status, 'pk_battle', v.id::text);
  return v;
end $$;
