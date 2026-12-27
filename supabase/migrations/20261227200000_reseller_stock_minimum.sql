-- A brand-new reseller's first stock top-up must be at least 10,000 diamonds (owner, 27 Dec 2026).
-- Later top-ups for an already-started reseller aren't limited -- only the first ever grant.

create or replace function public.add_reseller_stock(p_user_number bigint, p_diamonds bigint,
                                                     p_pkr_received numeric default null, p_note text default null)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_user text; v_stock bigint; v_has_started boolean;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_diamonds is null or p_diamonds = 0 or abs(p_diamonds) > 100000000 then raise exception 'invalid_amount'; end if;
  if p_pkr_received is not null and p_pkr_received < 0 then raise exception 'invalid_amount'; end if;
  select r.user_id into v_user from public.resellers r join public.profiles p on p.id = r.user_id
   where p.user_number = p_user_number for update of r;
  if v_user is null then raise exception 'not_a_reseller'; end if;
  if p_diamonds > 0 then
    select exists(select 1 from public.reseller_stock_entries where reseller_id = v_user and kind = 'stock_added')
      into v_has_started;
    if not v_has_started and p_diamonds < 10000 then raise exception 'below_minimum_startup_stock'; end if;
  end if;
  update public.resellers set stock = stock + p_diamonds, updated_at = now() where user_id = v_user
    returning stock into v_stock;
  if v_stock < 0 then raise exception 'insufficient_stock'; end if;
  insert into public.reseller_stock_entries (reseller_id, delta, stock_after, kind, pkr_received, note, created_by)
    values (v_user, p_diamonds, v_stock, case when p_diamonds > 0 then 'stock_added' else 'stock_removed' end,
            p_pkr_received, nullif(btrim(p_note), ''), uid);
  perform private.audit('reseller_stock', 'user', v_user,
    jsonb_build_object('diamonds', p_diamonds, 'pkr_received', p_pkr_received, 'stock_after', v_stock));
  return v_stock;
end $$;
