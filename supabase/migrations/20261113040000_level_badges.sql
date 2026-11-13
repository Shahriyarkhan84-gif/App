-- Level badges in live rooms (owner, 13 Nov: make the Wealth badge and Host badge real).
-- levels_of(users) gives the wealth and host level of up to 100 people (a live room's chat), so the
-- app can show each sender's badge. Levels are public, like on a profile; amounts stay private.

create or replace function private.level_number(p_amount bigint, p_curve jsonb)
returns int language plpgsql immutable set search_path = ''
as $$
declare
  base numeric := greatest(coalesce((p_curve ->> 'base')::numeric, 100), 1);
  ex numeric := greatest(coalesce((p_curve ->> 'exp')::numeric, 2.5), 1);
  top int := least(greatest(coalesce((p_curve ->> 'max')::int, 50), 1), 200);
  amt bigint := greatest(coalesce(p_amount, 0), 0);
  lvl int := 1;
begin
  while lvl < top and round(base * power(lvl, ex)) <= amt loop
    lvl := lvl + 1;
  end loop;
  return lvl;
end $$;
revoke all on function private.level_number(bigint, jsonb) from public;

create or replace function public.levels_of(p_users text[])
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  curves jsonb := coalesce((select value from public.platform_settings where key = 'levels'), '{}'::jsonb);
  ids text[];
begin
  if public.requesting_user_id() is null then raise exception 'not_authenticated'; end if;
  select array_agg(distinct u) into ids from unnest(coalesce(p_users, '{}')) u where u is not null;
  if coalesce(array_length(ids, 1), 0) = 0 then return '{}'::jsonb; end if;
  if array_length(ids, 1) > 100 then raise exception 'too_many_users'; end if;
  return (
    select coalesce(jsonb_object_agg(u, jsonb_build_object(
      'wealth', private.level_number((select coalesce(sum(g.coins_total - g.clawed_coins), 0) from public.gifts g where g.sender_id = u)::bigint, curves -> 'wealth'),
      'host', private.level_number((select coalesce(sum(greatest(g.coins_total - g.clawed_coins, 0)), 0) from public.gifts g where g.host_id = u)::bigint, curves -> 'host'))), '{}'::jsonb)
    from unnest(ids) u);
end $$;
revoke all on function public.levels_of(text[]) from public, anon;
grant execute on function public.levels_of(text[]) to authenticated;

-- The badges are live now: drop the "coming soon" flag from the default privileges.
update public.platform_settings
set value = jsonb_build_object(
  'wealth', (select coalesce(jsonb_agg(case when e ->> 'title' = 'Wealth badge' then (e - 'soon') || '{"body": "Your level badge next to your name in live room chat."}' else e end), '[]'::jsonb) from jsonb_array_elements(value -> 'wealth') e),
  'host', (select coalesce(jsonb_agg(case when e ->> 'title' = 'Host badge' then (e - 'soon') || '{"body": "Your level badge next to your name when you chat in your own live."}' else e end), '[]'::jsonb) from jsonb_array_elements(value -> 'host') e))
where key = 'level_privileges';
