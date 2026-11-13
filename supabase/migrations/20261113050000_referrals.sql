-- Referrals (owner, 13 Nov: "referral page for marketing", design A). Each user's invite link is
-- their ID (zynalive.com/i/<user_number>). A new account can be credited to one inviter, once, within
-- 7 days of signing up. No rewards here: rewards touch money and wait for the owner's numbers.

create table if not exists public.referrals (
  user_id text primary key references public.profiles(id) on delete cascade,
  referrer_id text not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint referrals_not_self check (user_id <> referrer_id)
);
create index if not exists referrals_referrer_idx on public.referrals (referrer_id, created_at desc);
alter table public.referrals enable row level security;
revoke all on public.referrals from anon, authenticated;
grant select on public.referrals to authenticated;
drop policy if exists "own referrals readable" on public.referrals;
create policy "own referrals readable" on public.referrals for select to authenticated
  using (referrer_id = public.requesting_user_id() or user_id = public.requesting_user_id());

-- Credit the signed-in user to the inviter with this ID.
create or replace function public.claim_referral(p_code bigint)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
  me public.profiles%rowtype;
  inviter public.profiles%rowtype;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  select * into me from public.profiles where id = uid;
  if not found then raise exception 'not_found'; end if;
  if exists (select 1 from public.referrals where user_id = uid) then raise exception 'already_referred'; end if;
  if me.created_at < now() - interval '7 days' then raise exception 'too_late'; end if;
  select * into inviter from public.profiles where user_number = p_code and deleted_at is null;
  if not found then raise exception 'invalid_code'; end if;
  if inviter.id = uid then raise exception 'own_code'; end if;
  insert into public.referrals (user_id, referrer_id) values (uid, inviter.id);
  return jsonb_build_object('inviter', coalesce(inviter.display_name, inviter.username, 'a friend'));
end $$;
revoke all on function public.claim_referral(bigint) from public, anon;
grant execute on function public.claim_referral(bigint) to authenticated;

-- People who joined with my link (newest first), and whether they have gone live.
create or replace function public.my_referrals()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  uid text := public.requesting_user_id();
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  return jsonb_build_object(
    'count', (select count(*) from public.referrals where referrer_id = uid),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'display_name', p.display_name, 'username', p.username, 'avatar_url', p.avatar_url,
        'joined_at', r.created_at, 'went_live', exists (select 1 from public.streams s where s.host_id = p.id)) order by r.created_at desc)
      from (select * from public.referrals where referrer_id = uid order by created_at desc limit 100) r
      join public.profiles p on p.id = r.user_id and p.deleted_at is null), '[]'::jsonb));
end $$;
revoke all on function public.my_referrals() from public, anon;
grant execute on function public.my_referrals() to authenticated;
