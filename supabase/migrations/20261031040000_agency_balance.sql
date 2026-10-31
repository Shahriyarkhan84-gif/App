-- Agency diamond balance. The agency buys diamonds from the owner at a wholesale price (Rs 3,000 per
-- 100,000 today); the owner records it with add_agency_balance (rupees received kept in the log). The
-- agency's admins and managers send diamonds from the balance to buyers' Zynalive IDs in the Agency
-- portal (agency_send_diamonds). Agents can't send. Only the owner creates balance; the agency only
-- moves what it holds. The buyer's side is an ordinary coin_transactions row of kind 'agency'.

alter table public.agencies add column if not exists diamond_balance bigint not null default 0;
alter table public.agencies drop constraint if exists agencies_diamond_balance_check;
alter table public.agencies add constraint agencies_diamond_balance_check check (diamond_balance >= 0);

alter table public.coin_transactions drop constraint if exists coin_transactions_kind_check;
alter table public.coin_transactions add constraint coin_transactions_kind_check
  check (kind in ('purchase', 'gift_sent', 'refund', 'chargeback', 'adjustment', 'frame_purchase', 'promotion', 'reseller', 'agency'));

create table if not exists public.agency_balance_entries (
  id bigint generated always as identity primary key,
  agency_id uuid not null references public.agencies(id) on delete cascade,
  delta bigint not null check (delta <> 0),
  balance_after bigint not null check (balance_after >= 0),
  kind text not null check (kind in ('topup', 'taken_back', 'sent')),
  recipient_id text references public.profiles(id) on delete set null,
  pkr_received numeric(14, 2) check (pkr_received is null or pkr_received >= 0),
  note text check (char_length(note) <= 120),
  idempotency_key text check (char_length(idempotency_key) between 8 and 100),
  created_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (agency_id, idempotency_key)
);
create index if not exists agency_balance_entries_agency_idx on public.agency_balance_entries (agency_id, id desc);
alter table public.agency_balance_entries enable row level security;
revoke all on public.agency_balance_entries from anon, authenticated;

-- The caller's role in an agency ('admin' for the manager of record), or null.
create or replace function private.agency_role(p_agency uuid, p_user text)
returns text language sql stable security definer set search_path = ''
as $$
  select case when a.manager_id = p_user then 'admin'
              else (select m.member_role from public.agency_members m where m.agency_id = a.id and m.user_id = p_user) end
  from public.agencies a where a.id = p_agency
$$;
revoke all on function private.agency_role(uuid, text) from public, anon, authenticated;

-- Owner tops up (or, negative, takes back) an agency's balance.
create or replace function public.add_agency_balance(p_agency uuid, p_diamonds bigint,
                                                     p_pkr_received numeric default null, p_note text default null)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_bal bigint;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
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

-- An agency admin or manager sends diamonds from the agency balance to a buyer. A retried key
-- returns the first result and moves nothing twice.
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
  if v_to = uid then raise exception 'cannot_send_to_self'; end if;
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

-- Balance and last 50 movements, for the agency's admins and managers (and the owner).
create or replace function public.agency_balance(p_agency uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v_role text := private.agency_role(p_agency, uid);
begin
  if coalesce(v_role, '') not in ('admin', 'manager') and not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'balance', (select diamond_balance from public.agencies where id = p_agency),
    'can_send', v_role in ('admin', 'manager'),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'delta', e.delta, 'kind', e.kind, 'balance_after', e.balance_after,
                                          'recipient_number', p.user_number, 'recipient_name', coalesce(p.display_name, p.username),
                                          'pkr_received', e.pkr_received, 'created_at', e.created_at) order by e.id desc)
      from (select * from public.agency_balance_entries where agency_id = p_agency order by id desc limit 50) e
      left join public.profiles p on p.id = e.recipient_id), '[]'::jsonb));
end $$;

-- Owner view: every agency's balance.
create or replace function public.agency_balance_list()
returns table (agency_id uuid, diamond_balance bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return query select a.id, a.diamond_balance from public.agencies a;
end $$;

revoke all on function public.add_agency_balance(uuid, bigint, numeric, text), public.agency_send_diamonds(uuid, bigint, bigint, text),
  public.agency_balance(uuid), public.agency_balance_list() from public, anon;
grant execute on function public.add_agency_balance(uuid, bigint, numeric, text), public.agency_send_diamonds(uuid, bigint, bigint, text),
  public.agency_balance(uuid), public.agency_balance_list() to authenticated;

-- The balance is read only through agency_balance() / agency_balance_list(): agents can see their
-- agency's row but not its balance.
revoke select on public.agencies from authenticated;
grant select (id, code, name, manager_id, status, created_at) on public.agencies to authenticated;
