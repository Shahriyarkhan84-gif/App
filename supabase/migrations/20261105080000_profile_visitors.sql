-- Visitors list (5 Nov 2026): the owner of a profile can see who visited it, newest first, one row per
-- person with their last visit and number of visit days. Nobody can see anyone else's visitors, the
-- table itself stays closed to clients, and blocked people (either way) and deleted accounts are left out.
create or replace function public.my_profile_visitors(p_limit int default 200)
returns table (viewer_id text, display_name text, username text, avatar_url text, user_number bigint, last_visit date, visits int)
language plpgsql stable security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id();
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  return query
    select v.viewer_id, p.display_name, p.username, p.avatar_url, p.user_number::bigint, max(v.day), count(*)::int
      from public.profile_views v
      join public.profiles p on p.id = v.viewer_id and p.deleted_at is null
     where v.user_id = uid
       and not exists (select 1 from public.user_blocks b
                        where (b.blocker_id = uid and b.blocked_id = v.viewer_id)
                           or (b.blocker_id = v.viewer_id and b.blocked_id = uid))
     group by v.viewer_id, p.display_name, p.username, p.avatar_url, p.user_number
     order by max(v.day) desc, count(*) desc
     limit least(greatest(coalesce(p_limit, 200), 1), 500);
end $$;

revoke all on function public.my_profile_visitors(int) from public, anon;
grant execute on function public.my_profile_visitors(int) to authenticated;
