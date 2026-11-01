-- Zynalive's own brand accounts ("Zynalive Music", "Zynalive Gaming", ...), shown with an Official
-- badge so nobody mistakes them for people. The owner creates them (no email, no sign-in: no Clerk
-- user has their id), pins them to Home's Featured row, and the app ranks them after real people:
-- real pins, then hosts live now, then official accounts, so a real host going live takes an
-- official account's place automatically.

alter table public.profiles add column if not exists is_official boolean not null default false;
grant select (is_official) on public.profiles to anon, authenticated;

create or replace function public.create_official_account(p_name text, p_bio text default null, p_avatar_url text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := btrim(p_name);
  v_id text := 'official_' || replace(gen_random_uuid()::text, '-', '');
  v_slug text;
  v_row public.profiles;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if v_name is null or char_length(v_name) not between 2 and 40 then raise exception 'invalid_name'; end if;
  if p_avatar_url is not null and p_avatar_url !~ '^https://[A-Za-z0-9.-]+/[A-Za-z0-9._/-]{1,200}$' then raise exception 'invalid_photo'; end if;
  v_slug := left(regexp_replace(lower(v_name), '[^a-z0-9]+', '_', 'g'), 19) || '_' || substr(md5(v_id), 1, 4);
  insert into public.profiles (id, username, display_name, bio, avatar_url, is_official)
    values (v_id, v_slug, v_name, nullif(left(btrim(coalesce(p_bio, '')), 160), ''), p_avatar_url, true)
    returning * into v_row;
  perform private.audit('official_account_created', 'user', v_id, jsonb_build_object('name', v_name));
  return jsonb_build_object('id', v_row.id, 'user_number', v_row.user_number, 'name', v_row.display_name);
end $$;
revoke all on function public.create_official_account(text, text, text) from public, anon;
grant execute on function public.create_official_account(text, text, text) to authenticated;
