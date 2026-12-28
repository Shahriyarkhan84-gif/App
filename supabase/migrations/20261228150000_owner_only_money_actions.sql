-- Owner-only (owner's bug list, 28 Dec 2026, item 1): any admin could change the withdrawal rate,
-- turn on automatic payouts, add diamonds to a reseller/agency, and approve refunds -- all of
-- these create or move real money, with nothing stopping a regular admin from doing it alone.
-- Restricted to public.is_owner() (role = OWNER_ADMIN), the same gate set_user_role already uses
-- for sensitive owner-level actions.

-- set_platform_setting is generic (any key), so only the two money-moving keys are restricted;
-- everything else an admin already sets through it (e.g. vip_plans) is unaffected.
create or replace function public.set_platform_setting(p_key text, p_value jsonb)
returns public.platform_settings language plpgsql security definer set search_path = ''
as $$
declare v public.platform_settings;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_key in ('withdrawal', 'payouts') and not public.is_owner() then raise exception 'forbidden'; end if;
  update public.platform_settings set value = p_value, updated_at = now() where key = p_key returning * into v;
  if not found then raise exception 'not_found'; end if;
  perform private.audit('setting_changed', 'setting', p_key, p_value);
  return v;
end $$;

create or replace function public.add_reseller_stock(p_user_number bigint, p_diamonds bigint,
                                                     p_pkr_received numeric default null, p_note text default null)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_user text; v_stock bigint; v_has_started boolean;
begin
  if not public.is_owner() then raise exception 'forbidden'; end if;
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

create or replace function public.add_agency_balance(p_agency uuid, p_diamonds bigint,
                                                     p_pkr_received numeric default null, p_note text default null)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_bal bigint;
begin
  if not public.is_owner() then raise exception 'forbidden'; end if;
  if p_diamonds is null or p_diamonds = 0 or abs(p_diamonds) > 1000000000 then raise exception 'invalid_amount'; end if;
  if p_pkr_received is not null and p_pkr_received < 0 then raise exception 'invalid_amount'; end if;
  update public.agencies set diamond_balance = diamond_balance + p_diamonds where id = p_agency
    returning diamond_balance into v_bal;
  if not found then raise exception 'not_found'; end if;
  if v_bal < 0 then raise exception 'insufficient_balance'; end if;
  insert into public.agency_balance_entries (agency_id, delta, balance_after, kind, pkr_received, note, created_by)
    values (p_agency, p_diamonds, v_bal, case when p_diamonds > 0 then 'topup' else 'taken_back' end,
            p_pkr_received, nullif(btrim(p_note), ''), uid);
  perform private.audit('agency_balance', 'agency', p_agency::text,
    jsonb_build_object('diamonds', p_diamonds, 'pkr_received', p_pkr_received, 'balance_after', v_bal));
  return v_bal;
end $$;

create or replace function public.review_refund(p_request_id uuid, p_approve boolean)
returns public.refund_requests language plpgsql security definer set search_path = '' as $$
declare v_req public.refund_requests; v public.payments;
begin
  -- Approving moves money back out; denying doesn't, so it stays open to any admin as before.
  if p_approve and not public.is_owner() then raise exception 'forbidden'; end if;
  if not p_approve and not public.is_platform_admin() then raise exception 'forbidden'; end if;
  select * into v_req from public.refund_requests where id = p_request_id and status = 'requested' for update;
  if not found then raise exception 'not_found'; end if;
  if p_approve then
    select * into v from public.payments where id = v_req.payment_id for update;
    if v.provider = 'stripe' then raise exception 'refund_through_stripe'; end if;
    if v.status <> 'paid' then raise exception 'payment_not_refundable'; end if;
    update public.payments set status = 'refunded' where id = v.id;
    perform private.reverse_payment_coins(v, 'refund');
  end if;
  update public.refund_requests set status = case when p_approve then 'approved' else 'denied' end,
    reviewed_by = public.requesting_user_id() where id = p_request_id returning * into v_req;
  perform private.audit('refund_' || v_req.status, 'refund_request', p_request_id::text);
  perform private.notify(v_req.user_id, 'refund', 'Refund ' || v_req.status, null, jsonb_build_object('payment_id', v_req.payment_id));
  return v_req;
end $$;
