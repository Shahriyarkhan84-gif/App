-- Room notice (owner, 13 Nov): the host writes a short notice shown at the top of their audio live.
alter table public.rooms add column if not exists notice text check (notice is null or char_length(notice) <= 80);

create or replace function public.set_room_notice(p_notice text)
returns text language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v text := nullif(btrim(coalesce(p_notice, '')), '');
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.rooms where host_id = uid) then raise exception 'not_a_host'; end if;
  if v is not null and char_length(v) > 80 then raise exception 'invalid_text'; end if;
  v := case when v is null then null else private.filter_text(v) end;
  update public.rooms set notice = v where host_id = uid;
  return v;
end $$;
revoke all on function public.set_room_notice(text) from public, anon;
grant execute on function public.set_room_notice(text) to authenticated;
