-- VIP membership (Figma "VIP & SVIP"): monthly tiers VIP / Super VIP / Diamond VIP, paid through
-- Stripe Billing (subscription Checkout). Separate from SVIP (earned from diamonds bought).
-- The membership row is written only by the Stripe webhook through internal_set_vip(), from
-- Stripe's own subscription data; users read their own row. Prices are set by the owner in
-- platform_settings.vip_plans (minor units; null = not on sale yet).
insert into public.platform_settings (key, value)
values ('vip_plans', '{"currency":"pkr","vip":null,"super":null,"diamond":null}')
on conflict (key) do nothing;

create table if not exists public.vip_memberships (
  user_id text primary key references public.profiles(id) on delete cascade,
  tier text not null check (tier in ('vip', 'super', 'diamond')),
  status text not null check (status in ('active', 'past_due', 'canceled', 'incomplete')),
  current_period_end timestamptz,
  stripe_customer_id text,
  stripe_subscription_id text unique,
  updated_at timestamptz not null default now()
);
alter table public.vip_memberships enable row level security;
revoke all on public.vip_memberships from anon, authenticated;
grant select on public.vip_memberships to authenticated;
drop policy if exists "own vip membership" on public.vip_memberships;
create policy "own vip membership" on public.vip_memberships for select to authenticated
  using (user_id = public.requesting_user_id());

-- Anyone's current VIP tier (for badges): only the tier, never billing details.
create or replace function public.vip_tier(p_user text)
returns text language sql stable security definer set search_path = ''
as $$
  select tier from public.vip_memberships
  where user_id = p_user and status in ('active', 'past_due')
    and (current_period_end is null or current_period_end > now())
$$;
revoke execute on function public.vip_tier(text) from public, anon;
grant execute on function public.vip_tier(text) to authenticated;

-- Webhook only (service role): mirror Stripe's subscription onto the member's row.
create or replace function public.internal_set_vip(p_user text, p_tier text, p_status text, p_period_end timestamptz,
  p_customer text, p_subscription text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_tier is null or p_tier not in ('vip', 'super', 'diamond') then raise exception 'invalid_tier'; end if;
  if p_status is null or p_status not in ('active', 'past_due', 'canceled', 'incomplete') then raise exception 'invalid_status'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'user_not_found'; end if;
  -- An old subscription's late events must not overwrite a newer one.
  if exists (select 1 from public.vip_memberships where user_id = p_user and stripe_subscription_id is distinct from p_subscription
             and status in ('active', 'past_due') and p_status in ('canceled', 'incomplete')) then
    return;
  end if;
  insert into public.vip_memberships as v (user_id, tier, status, current_period_end, stripe_customer_id, stripe_subscription_id, updated_at)
  values (p_user, p_tier, p_status, p_period_end, p_customer, p_subscription, now())
  on conflict (user_id) do update set tier = excluded.tier, status = excluded.status,
    current_period_end = excluded.current_period_end,
    stripe_customer_id = coalesce(excluded.stripe_customer_id, v.stripe_customer_id),
    stripe_subscription_id = excluded.stripe_subscription_id, updated_at = now();
  perform private.audit('vip_changed', 'user', p_user, jsonb_build_object('tier', p_tier, 'status', p_status), 'system');
end $$;
revoke execute on function public.internal_set_vip(text, text, text, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.internal_set_vip(text, text, text, timestamptz, text, text) to service_role;
