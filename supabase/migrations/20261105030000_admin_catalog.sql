-- Admin console, batch 2 (admin.zynalive.com): diamond packages, gift catalogue, frames, audit log,
-- word filters. Platform admins only. Items are switched off rather than deleted (purchases and gifts
-- point at them). Every change is audited with the old and new values.

-- Diamond packages ------------------------------------------------------------------------------
create or replace function public.admin_coin_packages()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return coalesce((select jsonb_agg(to_jsonb(p) order by p.region, p.sort, p.price_minor) from public.coin_packages p), '[]'::jsonb);
end $$;

create or replace function public.admin_upsert_coin_package(
  p_id int, p_name text, p_coins bigint, p_price_minor bigint, p_currency text, p_region text,
  p_active boolean default true, p_sort int default 0, p_store_product_id text default null
)
returns public.coin_packages language plpgsql security definer set search_path = ''
as $$
declare v public.coin_packages; v_old jsonb;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 2 then raise exception 'invalid_name'; end if;
  if coalesce(p_coins, 0) <= 0 or coalesce(p_price_minor, 0) <= 0 then raise exception 'invalid_amount'; end if;
  if lower(coalesce(p_currency, '')) !~ '^[a-z]{3}$' then raise exception 'invalid_currency'; end if;
  if not exists (select 1 from public.regions where code = p_region) then raise exception 'invalid_region'; end if;
  if p_id is null then
    insert into public.coin_packages (name, coins, price_minor, currency, region, active, sort, store_product_id)
      values (trim(p_name), p_coins, p_price_minor, lower(p_currency), p_region, coalesce(p_active, true), coalesce(p_sort, 0), nullif(trim(p_store_product_id), ''))
      returning * into v;
  else
    select to_jsonb(p) into v_old from public.coin_packages p where id = p_id;
    if v_old is null then raise exception 'not_found'; end if;
    update public.coin_packages set name = trim(p_name), coins = p_coins, price_minor = p_price_minor, currency = lower(p_currency),
      region = p_region, active = coalesce(p_active, true), sort = coalesce(p_sort, 0), store_product_id = nullif(trim(p_store_product_id), '')
      where id = p_id returning * into v;
  end if;
  perform private.audit('coin_package_saved', 'coin_package', v.id::text, jsonb_build_object('before', v_old, 'after', to_jsonb(v)));
  return v;
end $$;

-- Gift catalogue ---------------------------------------------------------------------------------
create or replace function public.admin_gifts()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'icon', g.icon, 'coin_price', g.coin_price,
    'active', g.active, 'sort', g.sort, 'regions', g.regions,
    'sent_30d', (select coalesce(sum(x.quantity), 0) from public.gifts x where x.gift_id = g.id and x.created_at > now() - interval '30 days'))
    order by g.sort, g.coin_price) from public.gift_catalog g), '[]'::jsonb);
end $$;

create or replace function public.admin_upsert_gift(
  p_id int, p_name text, p_icon text, p_coin_price int, p_active boolean default true, p_sort int default 0, p_regions text[] default null
)
returns public.gift_catalog language plpgsql security definer set search_path = ''
as $$
declare v public.gift_catalog; v_old jsonb;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 2 or char_length(trim(p_name)) > 30 then raise exception 'invalid_name'; end if;
  if char_length(trim(coalesce(p_icon, ''))) < 1 or char_length(trim(p_icon)) > 16 then raise exception 'invalid_icon'; end if;
  if coalesce(p_coin_price, 0) <= 0 then raise exception 'invalid_amount'; end if;
  if p_regions is not null and exists (select 1 from unnest(p_regions) r where r not in (select code from public.regions)) then raise exception 'invalid_region'; end if;
  if p_id is null then
    insert into public.gift_catalog (name, icon, coin_price, active, sort, regions)
      values (trim(p_name), trim(p_icon), p_coin_price, coalesce(p_active, true), coalesce(p_sort, 0), nullif(p_regions, '{}'))
      returning * into v;
  else
    select to_jsonb(g) into v_old from public.gift_catalog g where id = p_id;
    if v_old is null then raise exception 'not_found'; end if;
    update public.gift_catalog set name = trim(p_name), icon = trim(p_icon), coin_price = p_coin_price, active = coalesce(p_active, true),
      sort = coalesce(p_sort, 0), regions = nullif(p_regions, '{}') where id = p_id returning * into v;
  end if;
  perform private.audit('gift_saved', 'gift', v.id::text, jsonb_build_object('before', v_old, 'after', to_jsonb(v)));
  return v;
end $$;

-- Frames -------------------------------------------------------------------------------------------
create or replace function public.admin_frames()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'style', f.style, 'coin_price', f.coin_price,
    'duration_days', f.duration_days, 'active', f.active, 'sort', f.sort,
    'owners', (select count(*) from public.user_frames u where u.frame_id = f.id and (u.expires_at is null or u.expires_at > now())))
    order by f.sort, f.coin_price) from public.frame_catalog f), '[]'::jsonb);
end $$;

create or replace function public.admin_upsert_frame(
  p_id text, p_name text, p_style jsonb, p_coin_price int, p_duration_days int, p_active boolean default true, p_sort int default 0
)
returns public.frame_catalog language plpgsql security definer set search_path = ''
as $$
declare v public.frame_catalog; v_old jsonb;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if coalesce(p_id, '') !~ '^[a-z0-9_]{2,40}$' then raise exception 'invalid_id'; end if;
  if char_length(trim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'invalid_name'; end if;
  if coalesce(p_coin_price, 0) <= 0 then raise exception 'invalid_amount'; end if;
  if jsonb_typeof(p_style -> 'colors') is distinct from 'array' or jsonb_array_length(p_style -> 'colors') < 1
     or exists (select 1 from jsonb_array_elements_text(p_style -> 'colors') c where c !~ '^#[0-9a-fA-F]{6}$') then
    raise exception 'invalid_style';
  end if;
  select to_jsonb(f) into v_old from public.frame_catalog f where id = p_id;
  insert into public.frame_catalog (id, name, style, coin_price, duration_days, active, sort)
    values (p_id, trim(p_name), p_style, p_coin_price, p_duration_days, coalesce(p_active, true), coalesce(p_sort, 0))
    on conflict (id) do update set name = excluded.name, style = excluded.style, coin_price = excluded.coin_price,
      duration_days = excluded.duration_days, active = excluded.active, sort = excluded.sort
    returning * into v;
  perform private.audit('frame_saved', 'frame', v.id, jsonb_build_object('before', v_old, 'after', to_jsonb(v)));
  return v;
end $$;

-- Audit log ----------------------------------------------------------------------------------------
create or replace function public.admin_audit_log(p_q text default null, p_before bigint default null, p_limit int default 50)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare q text := nullif(trim(coalesce(p_q, '')), '');
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action, 'actor_kind', a.actor_kind, 'actor_id', a.actor_id,
      'actor_name', (select coalesce(p.display_name, p.username) from public.profiles p where p.id = a.actor_id),
      'target_type', a.target_type, 'target_id', a.target_id, 'details', a.details, 'created_at', a.created_at) order by a.id desc)
    from (
      select * from public.audit_logs x
      where (p_before is null or x.id < p_before)
        and (q is null or x.action ilike '%' || q || '%' or x.target_id = q or x.actor_id = q or x.target_type = q)
      order by x.id desc
      limit least(greatest(coalesce(p_limit, 50), 1), 200)
    ) a
  ), '[]'::jsonb);
end $$;

-- Word filters ------------------------------------------------------------------------------------
create or replace function public.admin_set_word_filter(p_term text, p_action text)
returns public.word_filters language plpgsql security definer set search_path = ''
as $$
declare v public.word_filters; t text := lower(trim(coalesce(p_term, '')));
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if char_length(t) not between 2 and 60 then raise exception 'invalid_term'; end if;
  if p_action not in ('mask', 'block') then raise exception 'invalid_action'; end if;
  insert into public.word_filters (term, action) values (t, p_action)
    on conflict (term) do update set action = excluded.action returning * into v;
  perform private.audit('word_filter_set', 'word_filter', t, jsonb_build_object('action', p_action));
  return v;
end $$;

create or replace function public.admin_remove_word_filter(p_term text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  delete from public.word_filters where term = lower(trim(coalesce(p_term, '')));
  if not found then raise exception 'not_found'; end if;
  perform private.audit('word_filter_removed', 'word_filter', lower(trim(p_term)), '{}'::jsonb);
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'admin_coin_packages()', 'admin_upsert_coin_package(int, text, bigint, bigint, text, text, boolean, int, text)',
    'admin_gifts()', 'admin_upsert_gift(int, text, text, int, boolean, int, text[])',
    'admin_frames()', 'admin_upsert_frame(text, text, jsonb, int, int, boolean, int)',
    'admin_audit_log(text, bigint, int)', 'admin_set_word_filter(text, text)', 'admin_remove_word_filter(text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
