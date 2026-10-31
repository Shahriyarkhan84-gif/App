-- Reseller diamond stock. An agency or reseller buys diamonds from the owner at a wholesale price
-- (Rs 3,000 per 100,000 today) and sends them to buyers' Zynalive IDs. Only the owner creates
-- stock (add_reseller_stock, with the rupees received recorded); a reseller can only move what they
-- hold (reseller_send_diamonds). Stock is kept apart from the reseller's own wallet. Every movement
-- is in reseller_stock_entries; the buyer's side is an ordinary coin_transactions row (kind 'reseller').

alter table public.resellers add column if not exists stock bigint not null default 0;
alter table public.resellers drop constraint if exists resellers_stock_check;
alter table public.resellers add constraint resellers_stock_check check (stock >= 0);

alter table public.coin_transactions drop constraint if exists coin_transactions_kind_check;
alter table public.coin_transactions add constraint coin_transactions_kind_check
  check (kind in ('purchase', 'gift_sent', 'refund', 'chargeback', 'adjustment', 'frame_purchase', 'promotion', 'reseller'));

create table if not exists public.reseller_stock_entries (
  id bigint generated always as identity primary key,
  reseller_id text not null references public.profiles(id) on delete cascade,
  delta bigint not null check (delta <> 0),
  stock_after bigint not null check (stock_after >= 0),
  kind text not null check (kind in ('stock_added', 'stock_removed', 'sent')),
  recipient_id text references public.profiles(id) on delete set null,
  pkr_received numeric(14, 2) check (pkr_received is null or pkr_received >= 0),
  note text check (char_length(note) <= 120),
  idempotency_key text check (char_length(idempotency_key) between 8 and 100),
  created_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (reseller_id, idempotency_key)
);
create index if not exists reseller_stock_entries_reseller_idx on public.reseller_stock_entries (reseller_id, id desc);
alter table public.reseller_stock_entries enable row level security;
revoke all on public.reseller_stock_entries from anon, authenticated;

-- Owner adds (or, with a negative amount, takes back) stock. p_pkr_received: what the reseller paid.
create or replace function public.add_reseller_stock(p_user_number bigint, p_diamonds bigint,
                                                     p_pkr_received numeric default null, p_note text default null)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_user text; v_stock bigint;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_diamonds is null or p_diamonds = 0 or abs(p_diamonds) > 100000000 then raise exception 'invalid_amount'; end if;
  if p_pkr_received is not null and p_pkr_received < 0 then raise exception 'invalid_amount'; end if;
  select r.user_id into v_user from public.resellers r join public.profiles p on p.id = r.user_id
   where p.user_number = p_user_number for update of r;
  if v_user is null then raise exception 'not_a_reseller'; end if;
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

-- A reseller sends diamonds from their stock to a buyer. Retrying with the same key returns the
-- first result and moves nothing twice.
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
  if v_to = uid then raise exception 'cannot_send_to_self'; end if;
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

-- The reseller's own stock and recent movements (resellers only).
create or replace function public.my_reseller_stock()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_res public.resellers;
begin
  select * into v_res from public.resellers where user_id = uid;
  if not found then return null; end if;
  return jsonb_build_object('stock', v_res.stock, 'active', v_res.active, 'entries', coalesce((
    select jsonb_agg(jsonb_build_object('id', e.id, 'delta', e.delta, 'kind', e.kind, 'stock_after', e.stock_after,
                                        'recipient_number', p.user_number, 'recipient_name', coalesce(p.display_name, p.username),
                                        'created_at', e.created_at) order by e.id desc)
    from (select * from public.reseller_stock_entries where reseller_id = uid order by id desc limit 50) e
    left join public.profiles p on p.id = e.recipient_id), '[]'::jsonb));
end $$;

-- Owner view: every reseller's stock.
create or replace function public.reseller_stock_list()
returns table (user_number bigint, stock bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return query select p.user_number::bigint, r.stock from public.resellers r join public.profiles p on p.id = r.user_id;
end $$;

revoke all on function public.add_reseller_stock(bigint, bigint, numeric, text), public.reseller_send_diamonds(bigint, bigint, text),
  public.my_reseller_stock(), public.reseller_stock_list() from public, anon;
grant execute on function public.add_reseller_stock(bigint, bigint, numeric, text), public.reseller_send_diamonds(bigint, bigint, text),
  public.my_reseller_stock(), public.reseller_stock_list() to authenticated;
