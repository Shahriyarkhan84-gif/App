-- Pakistan diamond packs at Rs 2.5 per diamond (owner, 14 Nov: "1000 diamonds = 2500 Pakistan rupees";
-- picked the new pack list 100 / 400 / 1,000 / 2,000 / 10,000). Old packs are switched off, not deleted
-- (past payments point at them), and renamed so names stay unique per region.
update public.coin_packages set active = false, name = name || ' (retired)'
  where region = 'PK' and coins not in (100, 400, 1000, 2000, 10000) and active and name not like '% (retired)';
update public.coin_packages set price_minor = 500000, name = 'Big', sort = 4, active = true
  where region = 'PK' and coins = 2000;
insert into public.coin_packages (name, coins, price_minor, currency, region, active, sort, store_product_id)
select v.name, v.coins, v.price_minor, 'pkr', 'PK', true, v.sort, v.product
from (values
  ('Starter', 100, 25000, 1, 'zynalive_diamonds_100'),
  ('Popular', 400, 100000, 2, 'zynalive_diamonds_400'),
  ('Value', 1000, 250000, 3, 'zynalive_diamonds_1000'),
  ('Mega', 10000, 2500000, 5, 'zynalive_diamonds_10000')
) as v(name, coins, price_minor, sort, product)
where not exists (select 1 from public.coin_packages p where p.region = 'PK' and p.coins = v.coins);
