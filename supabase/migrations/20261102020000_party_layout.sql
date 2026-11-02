-- Voice parties have two seat layouts the host chooses: 'spotlight' (host big on top, seats in
-- rows of four) and 'round' (seats in a circle around the host). Everyone in the room sees the
-- host's choice. Only the host changes it, through set_party_layout(); clients have no write grant
-- on rooms. Video parties always use the spotlight layout.
alter table public.rooms add column if not exists party_layout text not null default 'spotlight';
alter table public.rooms drop constraint if exists rooms_party_layout_check;
alter table public.rooms add constraint rooms_party_layout_check check (party_layout in ('spotlight', 'round'));

create or replace function public.set_party_layout(p_layout text)
returns public.rooms language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_room public.rooms;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if p_layout is null or p_layout not in ('spotlight', 'round') then raise exception 'invalid_layout'; end if;
  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
  update public.rooms set party_layout = p_layout, updated_at = now() where host_id = uid returning * into v_room;
  if not found then raise exception 'not_a_host'; end if;
  return v_room;
end $$;
revoke execute on function public.set_party_layout(text) from public, anon;
grant execute on function public.set_party_layout(text) to authenticated;
