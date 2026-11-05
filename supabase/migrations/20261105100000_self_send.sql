-- Self-send (owner decision, 5 Nov 2026): the owner, agency owners and resellers may send diamonds from
-- their reseller stock / agency balance to their own wallet. Agency managers still cannot. Every such send
-- is an ordinary 'sent' entry (recipient = sender) plus a coin_transactions credit, so it stays auditable.

create or replace function public.reseller_send_diamonds(p_user_number bigint, p_diamonds bigint, p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_res public.resellers;
  v_to text;
  v_to_name text;
  v_entry public.reseller_stock_entries;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then raise exception 'invalid_idempotency_key'; end if;
  select * into v_res from public.resellers where user_id = uid for update;
  if not found or not v_res.active then raise exception 'not_a_reseller'; end if;
  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;

  select * into v_entry from public.reseller_stock_entries where reseller_id = uid and idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('diamonds', -v_entry.delta, 'stock', v_entry.stock_after,
      'recipient', (select coalesce(display_name, username) from public.profiles where id = v_entry.recipient_id));
  end if;

  if p_diamonds is null or p_diamonds < 1 or p_diamonds > 100000000 then raise exception 'invalid_amount'; end if;
  select id, coalesce(display_name, username) into v_to, v_to_name from public.profiles
   where user_number = p_user_number and deleted_at is null;
  if v_to is null then raise exception 'user_not_found'; end if;
  -- Owner decision (5 Nov 2026): resellers may send stock to their own wallet; it is recorded like any send.
  if public.user_status(v_to) = 'banned' then raise exception 'recipient_restricted'; end if;
  if v_res.stock < p_diamonds then raise exception 'insufficient_stock'; end if;

  update public.resellers set stock = stock - p_diamonds, updated_at = now() where user_id = uid;
  insert into public.reseller_stock_entries (reseller_id, delta, stock_after, kind, recipient_id, idempotency_key, created_by)
    values (uid, -p_diamonds, v_res.stock - p_diamonds, 'sent', v_to, p_idempotency_key, uid)
    returning * into v_entry;
  perform private.lock_wallet(v_to);
  perform private.apply_coin_delta(v_to, p_diamonds, 'reseller', 'reseller', v_entry.id::text, 'reseller:' || v_entry.id);
  perform private.notify(v_to, 'reseller_diamonds', 'Diamonds received',
    p_diamonds::text || ' diamonds were added to your wallet by an official reseller.', jsonb_build_object('diamonds', p_diamonds));
  return jsonb_build_object('diamonds', p_diamonds, 'stock', v_entry.stock_after, 'recipient', v_to_name);
end $$;

create or replace function public.agency_send_diamonds(p_agency uuid, p_user_number bigint, p_diamonds bigint, p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  v_agency public.agencies;
  v_to text;
  v_to_name text;
  v_entry public.agency_balance_entries;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then raise exception 'invalid_idempotency_key'; end if;
  if coalesce(private.agency_role(p_agency, uid), '') not in ('admin', 'manager') then raise exception 'forbidden'; end if;
  if public.user_status(uid) <> 'active' then raise exception 'account_restricted'; end if;
  select * into v_agency from public.agencies where id = p_agency for update;
  if v_agency.status <> 'active' then raise exception 'agency_inactive'; end if;

  select * into v_entry from public.agency_balance_entries where agency_id = p_agency and idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('diamonds', -v_entry.delta, 'balance', v_entry.balance_after,
      'recipient', (select coalesce(display_name, username) from public.profiles where id = v_entry.recipient_id));
  end if;

  if p_diamonds is null or p_diamonds < 1 or p_diamonds > 1000000000 then raise exception 'invalid_amount'; end if;
  select id, coalesce(display_name, username) into v_to, v_to_name from public.profiles
   where user_number = p_user_number and deleted_at is null;
  if v_to is null then raise exception 'user_not_found'; end if;
  -- Owner decision (5 Nov 2026): the agency owner (admin) may send to their own wallet; managers may not.
  if v_to = uid and private.agency_role(p_agency, uid) <> 'admin' then raise exception 'cannot_send_to_self'; end if;
  if public.user_status(v_to) = 'banned' then raise exception 'recipient_restricted'; end if;
  if v_agency.diamond_balance < p_diamonds then raise exception 'insufficient_balance'; end if;

  update public.agencies set diamond_balance = diamond_balance - p_diamonds where id = p_agency;
  insert into public.agency_balance_entries (agency_id, delta, balance_after, kind, recipient_id, idempotency_key, created_by)
    values (p_agency, -p_diamonds, v_agency.diamond_balance - p_diamonds, 'sent', v_to, p_idempotency_key, uid)
    returning * into v_entry;
  perform private.lock_wallet(v_to);
  perform private.apply_coin_delta(v_to, p_diamonds, 'agency', 'agency', v_entry.id::text, 'agency:' || v_entry.id);
  perform private.notify(v_to, 'agency_diamonds', 'Diamonds received',
    p_diamonds::text || ' diamonds were added to your wallet by ' || v_agency.name || '.',
    jsonb_build_object('diamonds', p_diamonds, 'agency', v_agency.name));
  return jsonb_build_object('diamonds', p_diamonds, 'balance', v_entry.balance_after, 'recipient', v_to_name);
end $$;
