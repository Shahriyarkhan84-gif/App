-- A viewer sends a gift to a random live room (money path: wallet lock, ledger, host earnings).
\set uid random(1, :users)
\set hid random(1, :hosts)
begin;
set local role authenticated;
select set_config('request.jwt.claims', format('{"sub":"u%s"}', :uid), true);
-- A random ACTIVE gift, not a hardcoded id range: which ids are active changes with the catalog
-- (gifts 2 and 4 were deactivated 19 Nov), and a disabled gift isn't a load-test failure.
select loadtest.gift((select id from public.rooms where host_id = format('h%s', :hid)),
  (select id from public.gift_catalog where active order by random() limit 1));
commit;
