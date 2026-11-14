-- Phone number check before every withdrawal (owner, 14 Nov, design A): the app sends an SMS code to
-- the host's verified number through Clerk and only then asks for the withdrawal. The server checks it
-- too: Clerk's session token carries `fva` = [minutes since the last first-factor check, minutes since
-- the last second-factor check]. A withdrawal a user asks for themselves needs a check within the last
-- 10 minutes. Tokens without `fva` (older token formats) are let through so withdrawals never break
-- unseen; server-side payouts (no user in the token) are not affected.
create or replace function private.require_recent_code_for_withdrawal()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
  age int;
begin
  if claims ->> 'sub' is null or not (claims ? 'fva') then return new; end if;
  age := nullif(claims -> 'fva' ->> 0, '')::int;
  if age is null or age < 0 or age > 10 then raise exception 'phone_check_required'; end if;
  return new;
end $$;
drop trigger if exists withdrawals_require_recent_code on public.withdrawals;
create trigger withdrawals_require_recent_code before insert on public.withdrawals
  for each row execute function private.require_recent_code_for_withdrawal();
