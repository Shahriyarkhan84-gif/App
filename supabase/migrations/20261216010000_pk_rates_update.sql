-- Owner's new diamond recharge tiers (16 Dec 2026): Pakistan packs with bulk bonuses, replacing
-- 20261114020000_pk_prices_2_5.sql's flat Rs 2.5/diamond pack list.
--
-- The host/agency withdrawal rate the owner set alongside this (pkr_per_coin 1.6, value_pkr_per_coin
-- 2.5, agency_pkr_per_coin 0.5, min_coins 625) is a *live setting*, applied the same way as the
-- original 2026-10-31 rate (see docs/ECONOMY.md "Live rates") — directly via set_platform_setting,
-- not a migration — so a fresh test/dev database still starts with withdrawals unconfigured
-- (10_must_pass.sql's "rate not set" case) until an owner sets them.

-- Recharge: Rs 2.5 per diamond with bulk bonuses (2% from Rs 10,000, 3% from Rs 30,000). Old PK
-- packs are switched off, not deleted (past payments point at them).
update public.coin_packages set active = false, name = name || ' (retired)'
  where region = 'PK' and active and name not like '% (retired)';

insert into public.coin_packages (name, coins, price_minor, currency, region, active, sort, store_product_id) values
  ('Starter', 100, 25000, 'pkr', 'PK', true, 1, 'zynalive_diamonds_100'),
  ('Basic', 200, 50000, 'pkr', 'PK', true, 2, 'zynalive_diamonds_200'),
  ('Popular', 400, 100000, 'pkr', 'PK', true, 3, 'zynalive_diamonds_400'),
  ('Value', 1000, 250000, 'pkr', 'PK', true, 4, 'zynalive_diamonds_1000'),
  ('Plus', 2000, 500000, 'pkr', 'PK', true, 5, 'zynalive_diamonds_2000'),
  ('Big', 4080, 1000000, 'pkr', 'PK', true, 6, 'zynalive_diamonds_4080'),
  ('Super', 8160, 2000000, 'pkr', 'PK', true, 7, 'zynalive_diamonds_8160'),
  ('Pro', 12360, 3000000, 'pkr', 'PK', true, 8, 'zynalive_diamonds_12360'),
  ('Elite', 16480, 4000000, 'pkr', 'PK', true, 9, 'zynalive_diamonds_16480'),
  ('Premium', 20600, 5000000, 'pkr', 'PK', true, 10, 'zynalive_diamonds_20600'),
  ('Ultra', 30900, 7500000, 'pkr', 'PK', true, 11, 'zynalive_diamonds_30900'),
  ('Mega', 41200, 10000000, 'pkr', 'PK', true, 12, 'zynalive_diamonds_41200'),
  ('Giant', 82400, 20000000, 'pkr', 'PK', true, 13, 'zynalive_diamonds_82400'),
  ('Titan', 123600, 30000000, 'pkr', 'PK', true, 14, 'zynalive_diamonds_123600'),
  ('Legend', 164800, 40000000, 'pkr', 'PK', true, 15, 'zynalive_diamonds_164800');
