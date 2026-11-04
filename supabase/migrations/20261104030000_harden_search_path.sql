-- Security advisor: _diamond_check_amount (a helper that exists on the live project) had a
-- role-mutable search_path. Pin it like every other function. No-op where the helper doesn't exist.
do $$
begin
  if exists (select 1 from pg_proc where proname = '_diamond_check_amount' and pronamespace = 'public'::regnamespace) then
    alter function public._diamond_check_amount(bigint) set search_path = '';
  end if;
end $$;
