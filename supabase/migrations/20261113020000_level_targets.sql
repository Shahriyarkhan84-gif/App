-- Levels: every level's target in the result (for the level explanation lists), and the host
-- level counts diamonds received from gifts (owner, 13 Nov: "host level = receiving diamonds").

create or replace function private.level_on_curve(p_amount bigint, p_curve jsonb)
returns jsonb language plpgsql immutable set search_path = ''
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
  return jsonb_build_object(
    'level', lvl,
    'amount', amt,
    'current', round(base * power(lvl - 1, ex))::bigint,
    'next', case when lvl >= top then null else round(base * power(lvl, ex))::bigint end,
    'max', top,
    'targets', (select jsonb_agg(round(base * power(g - 1, ex))::bigint order by g) from generate_series(1, top) g));
end $$;
revoke all on function private.level_on_curve(bigint, jsonb) from public;

create or replace function public.my_levels()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  curves jsonb := coalesce((select value from public.platform_settings where key = 'levels'), '{}'::jsonb);
  spent bigint;
  received bigint;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  select coalesce(sum(coins_total - clawed_coins), 0) into spent from public.gifts where sender_id = uid;
  select coalesce(sum(greatest(coins_total - clawed_coins, 0)), 0) into received from public.gifts where host_id = uid;
  return jsonb_build_object(
    'wealth', private.level_on_curve(spent, curves -> 'wealth'),
    'host', private.level_on_curve(received, curves -> 'host'));
end $$;
revoke all on function public.my_levels() from public, anon;
grant execute on function public.my_levels() to authenticated;
