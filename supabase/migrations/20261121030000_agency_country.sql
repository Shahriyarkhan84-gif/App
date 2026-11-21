-- Country owner tag (owner's pick C2 "Navy crown", colour M9 "each country its own colour", 21 Nov 2026).
-- Each agency has a country that only platform admins set (owners can't change it). Agency owners show a
-- tag with that country's flag and "PK Owner" / "IN Owner" / ….
alter table public.agencies add column if not exists country text;
alter table public.agencies drop constraint if exists agencies_country_check;
alter table public.agencies add constraint agencies_country_check check (country is null or country ~ '^[A-Z]{2}$');

-- Start from the owner's profile country (or sign-up country); the owner can correct it in the admin panel.
update public.agencies a set country = upper(coalesce(nullif(p.country, ''), nullif(p.signup_country, '')))
  from public.profiles p
  where p.id = a.manager_id and a.country is null
    and upper(coalesce(nullif(p.country, ''), nullif(p.signup_country, ''))) ~ '^[A-Z]{2}$';

-- Platform admins only.
create or replace function public.admin_set_agency_country(p_agency uuid, p_country text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v text := nullif(upper(trim(coalesce(p_country, ''))), '');
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if v is not null and v !~ '^[A-Z]{2}$' then raise exception 'invalid_country'; end if;
  update public.agencies set country = v where id = p_agency;
  if not found then raise exception 'not_found'; end if;
end $$;
revoke execute on function public.admin_set_agency_country(uuid, text) from public, anon;
grant execute on function public.admin_set_agency_country(uuid, text) to authenticated;

-- Signed-in users: the country tag of an active agency's owner (null when the user owns no active agency).
create or replace function public.agency_owner_country(p_user text)
returns text language sql stable security definer set search_path = ''
as $$
  select a.country from public.agencies a
  where a.manager_id = p_user and a.status = 'active' and a.country is not null
  order by a.created_at limit 1
$$;
revoke execute on function public.agency_owner_country(text) from public;
grant execute on function public.agency_owner_country(text) to authenticated;
