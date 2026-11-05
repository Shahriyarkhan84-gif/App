-- Visitors page v2 (5 Nov 2026): keep the time of each person's latest visit that day, and give the
-- owner one call with the totals and the last 30 visitors (with their VIP progress for the badge).
alter table public.profile_views add column if not exists last_at timestamptz not null default now();

create or replace function public.record_profile_view(p_user text)
returns void language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id();
begin
  if uid is null or p_user is null or uid = p_user then return; end if;
  if not exists (select 1 from public.profiles where id = p_user and deleted_at is null) then return; end if;
  insert into public.profile_views (user_id, viewer_id) values (p_user, uid)
    on conflict (user_id, viewer_id, day) do update set last_at = now();
end $$;

drop function if exists public.my_profile_visitors(int);

-- Only your own visitors; blocked people (either way) and deleted accounts are left out of the list.
-- total = visit days ever (the same number as the profile's "N visitors"); today = people today.
create or replace function public.my_profile_visitors(p_limit int default 30)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id();
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  return jsonb_build_object(
    'total', (select count(*) from public.profile_views where user_id = uid),
    'today', (select count(*) from public.profile_views where user_id = uid and day = current_date),
    'visitors', coalesce((
      select jsonb_agg(row_to_json(x) order by x.last_at desc)
        from (
          select v.viewer_id, p.display_name, p.username, p.avatar_url, p.user_number, max(v.last_at) as last_at,
                 greatest(0, coalesce((select sum(t.delta) from public.coin_transactions t
                   where t.user_id = v.viewer_id and t.kind in ('purchase', 'refund', 'chargeback')), 0)) as diamonds_bought
            from public.profile_views v
            join public.profiles p on p.id = v.viewer_id and p.deleted_at is null
           where v.user_id = uid
             and not exists (select 1 from public.user_blocks b
                              where (b.blocker_id = uid and b.blocked_id = v.viewer_id)
                                 or (b.blocker_id = v.viewer_id and b.blocked_id = uid))
           group by v.viewer_id, p.display_name, p.username, p.avatar_url, p.user_number
           order by max(v.last_at) desc
           limit least(greatest(coalesce(p_limit, 30), 1), 100)
        ) x), '[]'::jsonb)
  );
end $$;

revoke all on function public.my_profile_visitors(int) from public, anon;
grant execute on function public.my_profile_visitors(int) to authenticated;
