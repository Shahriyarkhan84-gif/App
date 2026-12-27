-- Owner's new recharge rate (27 Dec 2026): Rs 2.6 per diamond, replacing the Rs 2.5 rate from
-- 20261216010000_pk_rates_update.sql. Same 15 PKR price points, same 2%/3% bulk-bonus structure
-- (2% from Rs 10,000, 3% from Rs 30,000); diamond counts recomputed at the new rate.
--
-- Withdrawal rates (pkr_per_coin, value_pkr_per_coin, agency_pkr_per_coin) are unchanged by this
-- migration -- those are live settings (platform_settings), not package rows, and the owner did
-- not ask to change them here.

update public.coin_packages set active = false, name = name || ' (retired)'
  where region = 'PK' and active and name not like '% (retired)';

insert into public.coin_packages (name, coins, price_minor, currency, region, active, sort, store_product_id) values
  ('Starter', 96, 25000, 'pkr', 'PK', true, 1, 'zynalive_diamonds_96'),
  ('Basic', 192, 50000, 'pkr', 'PK', true, 2, 'zynalive_diamonds_192'),
  ('Popular', 385, 100000, 'pkr', 'PK', true, 3, 'zynalive_diamonds_385'),
  ('Value', 962, 250000, 'pkr', 'PK', true, 4, 'zynalive_diamonds_962'),
  ('Plus', 1923, 500000, 'pkr', 'PK', true, 5, 'zynalive_diamonds_1923'),
  ('Big', 3923, 1000000, 'pkr', 'PK', true, 6, 'zynalive_diamonds_3923'),
  ('Super', 7846, 2000000, 'pkr', 'PK', true, 7, 'zynalive_diamonds_7846'),
  ('Pro', 11885, 3000000, 'pkr', 'PK', true, 8, 'zynalive_diamonds_11885'),
  ('Elite', 15847, 4000000, 'pkr', 'PK', true, 9, 'zynalive_diamonds_15847'),
  ('Premium', 19808, 5000000, 'pkr', 'PK', true, 10, 'zynalive_diamonds_19808'),
  ('Ultra', 29711, 7500000, 'pkr', 'PK', true, 11, 'zynalive_diamonds_29711'),
  ('Mega', 39616, 10000000, 'pkr', 'PK', true, 12, 'zynalive_diamonds_39616'),
  ('Giant', 79231, 20000000, 'pkr', 'PK', true, 13, 'zynalive_diamonds_79231'),
  ('Titan', 118847, 30000000, 'pkr', 'PK', true, 14, 'zynalive_diamonds_118847'),
  ('Legend', 158461, 40000000, 'pkr', 'PK', true, 15, 'zynalive_diamonds_158461');
