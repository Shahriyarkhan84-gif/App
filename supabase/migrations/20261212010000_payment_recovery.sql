-- Payment recovery (owner approved 12 Dec 2026, from the money review):
-- 1. A Stripe amount that doesn't match no longer closes the payment as `failed` for good: it goes to
--    `needs_review`, is never credited, and the owner and admins are told so they can refund it.
-- 2. A payment already closed as `failed` (for example by the 2-hour safety net) is still credited
--    once when Stripe's own data later says it was paid with the right amount.
-- 3. Approving a card refund sends the money back through Stripe (edge function `refund-send`) before
--    the coins are taken back; review_refund() no longer approves card payments on its own.
-- Coins are still credited only here, with data Stripe returned to the server.

alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments add constraint payments_status_check
  check (status in ('pending', 'paid', 'failed', 'refunded', 'disputed', 'dispute_lost', 'needs_review'));

-- Tells every owner and super admin (in-app notification + push through private.notify).
create or replace function private.notify_staff(p_type text, p_title text, p_body text, p_data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_id text;
begin
  for v_id in select id from public.profiles where role in ('OWNER_ADMIN', 'SUPER_ADMIN') loop
    perform private.notify(v_id, p_type, p_title, p_body, coalesce(p_data, '{}'::jsonb));
  end loop;
end $$;
revoke all on function private.notify_staff(text, text, text, jsonb) from public;

create or replace function public.internal_credit_payment(p_provider_ref text, p_payment_intent text, p_amount_minor bigint, p_currency text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v public.payments;
  v_split jsonb := private.setting('purchase_split');
  v_agency bigint := 0;
  v_platform bigint;
  v_reserve bigint;
  v_internal bigint;
  v_livekit bigint;
  v_balance bigint;
  v_was text;
begin
  select * into v from public.payments where provider = 'stripe' and provider_ref = p_provider_ref for update;
  if not found then raise exception 'unknown_payment'; end if;
  -- Pending, or closed as failed before Stripe confirmed it: Stripe's word that it was paid decides.
  if v.status not in ('pending', 'failed') then
    return jsonb_build_object('credited', false, 'reason', 'already_processed', 'status', v.status);
  end if;
  v_was := v.status;
  if v.amount_minor <> p_amount_minor or lower(v.currency) <> lower(p_currency) then
    update public.payments set status = 'needs_review', provider_payment_ref = coalesce(provider_payment_ref, p_payment_intent) where id = v.id;
    perform private.audit('payment_amount_mismatch', 'payment', v.id::text,
      jsonb_build_object('expected', v.amount_minor, 'got', p_amount_minor, 'currency', p_currency), 'system');
    perform private.notify_staff('payment_needs_review', 'Payment needs review',
      'Stripe charged a different amount than the coin pack. No coins were added: refund the buyer in Stripe.',
      jsonb_build_object('payment_id', v.id, 'expected', v.amount_minor, 'got', p_amount_minor, 'currency', p_currency));
    return jsonb_build_object('credited', false, 'reason', 'amount_mismatch');
  end if;

  update public.payments set status = 'paid', paid_at = now(), provider_payment_ref = p_payment_intent where id = v.id;
  perform private.lock_wallet(v.user_id);
  v_balance := private.apply_coin_delta(v.user_id, v.coins, 'purchase', 'payment', v.id::text, 'payment:' || v.id);
  if v_was = 'failed' then
    perform private.audit('payment_recovered', 'payment', v.id::text, jsonb_build_object('coins', v.coins), 'system');
  end if;

  -- Money path: agency margin -> platform -> coin reserve / internal -> LiveKit / owner.
  if v.agency_id is not null then
    v_agency := (v.amount_minor * (v_split ->> 'agency_margin_bps')::int) / 10000;
  end if;
  v_platform := v.amount_minor - v_agency;
  v_reserve := (v_platform * (v_split ->> 'coin_reserve_bps_of_platform')::int) / 10000;
  v_internal := v_platform - v_reserve;
  v_livekit := (v_internal * (v_split ->> 'livekit_bps_of_internal')::int) / 10000;

  insert into public.platform_ledger (bucket, unit, currency, amount, ref_type, ref_id)
  select b, 'minor', v.currency, a, 'payment', v.id::text
  from (values ('agency_margin', v_agency), ('coin_reserve', v_reserve),
               ('livekit_reserve', v_livekit), ('owner_revenue', v_internal - v_livekit)) t(b, a)
  where a <> 0;

  perform private.notify(v.user_id, 'coins_credited', 'Coins added',
    v.coins || ' coins were added to your wallet.', jsonb_build_object('payment_id', v.id));
  return jsonb_build_object('credited', true, 'coins', v.coins, 'balance', v_balance);
end $$;
revoke all on function public.internal_credit_payment(text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.internal_credit_payment(text, text, bigint, text) to service_role;

-- What refund-send needs before it asks Stripe: the card payment behind a request still waiting.
create or replace function public.internal_refund_target(p_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_req public.refund_requests; v public.payments;
begin
  select * into v_req from public.refund_requests where id = p_request and status = 'requested';
  if not found then raise exception 'not_found'; end if;
  select * into v from public.payments where id = v_req.payment_id;
  if v.provider <> 'stripe' then raise exception 'refund_in_store'; end if;
  if v.status not in ('paid', 'disputed') or v.provider_payment_ref is null then raise exception 'payment_not_refundable'; end if;
  return jsonb_build_object('payment_id', v.id, 'payment_intent', v.provider_payment_ref, 'amount_minor', v.amount_minor, 'currency', v.currency);
end $$;
revoke all on function public.internal_refund_target(uuid) from public, anon, authenticated;
grant execute on function public.internal_refund_target(uuid) to service_role;

-- After Stripe accepted the refund: take the coins back (idempotent with the charge.refunded webhook)
-- and close the request. Runs once per request.
create or replace function public.internal_complete_refund_request(p_request uuid, p_admin text)
returns public.refund_requests language plpgsql security definer set search_path = '' as $$
declare v_req public.refund_requests; v public.payments;
begin
  select * into v_req from public.refund_requests where id = p_request and status = 'requested' for update;
  if not found then raise exception 'not_found'; end if;
  select * into v from public.payments where id = v_req.payment_id;
  if v.provider_payment_ref is null then raise exception 'payment_not_refundable'; end if;
  perform public.internal_refund_payment(v.provider_payment_ref);
  update public.refund_requests set status = 'approved', reviewed_by = p_admin where id = p_request returning * into v_req;
  perform private.audit('refund_approved', 'refund_request', p_request::text, jsonb_build_object('stripe_refund', true, 'by', p_admin), 'user');
  perform private.notify(v_req.user_id, 'refund', 'Refund approved',
    'Your money is on its way back to your card. The coins from this purchase were removed.', jsonb_build_object('payment_id', v_req.payment_id));
  return v_req;
end $$;
revoke all on function public.internal_complete_refund_request(uuid, text) from public, anon, authenticated;
grant execute on function public.internal_complete_refund_request(uuid, text) to service_role;

-- Admins deny here; approving a card payment goes through refund-send so the money really goes back.
-- Store purchases (Google Play, App Store) are refunded in the store; their notifications reverse the coins.
create or replace function public.review_refund(p_request_id uuid, p_approve boolean)
returns public.refund_requests language plpgsql security definer set search_path = '' as $$
declare v_req public.refund_requests; v public.payments;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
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
revoke all on function public.review_refund(uuid, boolean) from public, anon;
grant execute on function public.review_refund(uuid, boolean) to authenticated;
