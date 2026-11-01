-- Test accounts ("Test 01" ...) the owner makes to try Home, profiles and pinning. They carry a
-- TEST badge everywhere, have no email, can't sign in (no Clerk user) and never host, so tapping one
-- opens its profile. On Home they come after real people and official accounts, and have their own
-- 25 pin places on top of the 27 for everyone else.

alter table public.profiles add column if not exists is_test boolean not null default false;
grant select (is_test) on public.profiles to anon, authenticated;

create or replace function public.create_test_account(p_name text, p_bio text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := btrim(p_name);
  v_id text := 'test_' || replace(gen_random_uuid()::text, '-', '');
  v_row public.profiles;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if v_name is null or char_length(v_name) not between 2 and 40 then raise exception 'invalid_name'; end if;
  insert into public.profiles (id, username, display_name, bio, is_test)
    values (v_id, left(regexp_replace(lower(v_name), '[^a-z0-9]+', '_', 'g'), 19) || '_' || substr(md5(v_id), 1, 4),
            v_name, nullif(left(btrim(coalesce(p_bio, '')), 160), ''), true)
    returning * into v_row;
  perform private.audit('test_account_created', 'user', v_id, jsonb_build_object('name', v_name));
  return jsonb_build_object('id', v_row.id, 'user_number', v_row.user_number, 'name', v_row.display_name);
end $$;
revoke all on function public.create_test_account(text, text) from public, anon;
grant execute on function public.create_test_account(text, text) to authenticated;

-- Pin limits: 27 for real and official IDs, 25 more for test accounts.
create or replace function public.set_profile_pinned(p_user text, p_pinned boolean, p_position int default 0)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_test boolean; v_limit int;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_pinned then
    select is_test into v_test from public.profiles where id = p_user and deleted_at is null;
    if not found then raise exception 'user_not_found'; end if;
    if public.user_status(p_user) <> 'active' then raise exception 'account_restricted'; end if;
    v_limit := case when v_test then 25 else 27 end;
    if (select count(*) from public.pinned_profiles pp join public.profiles p on p.id = pp.user_id
        where pp.user_id <> p_user and p.deleted_at is null and p.is_test = v_test) >= v_limit then
      raise exception 'pin_limit';
    end if;
    insert into public.pinned_profiles (user_id, position, pinned_by) values (p_user, coalesce(p_position, 0), public.requesting_user_id())
      on conflict (user_id) do update set position = excluded.position;
  else
    delete from public.pinned_profiles where user_id = p_user;
  end if;
  perform private.audit(case when p_pinned then 'profile_pinned' else 'profile_unpinned' end, 'user', p_user,
    jsonb_build_object('position', p_position));
end $$;
