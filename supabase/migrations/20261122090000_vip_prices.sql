-- VIP prices in diamonds (owner, 22 Nov 2026): 1 / 3 / 12 months for VIP 1–7.
update public.platform_settings set value = jsonb_set(value, '{prices}', '{
  "1":  [300, 700, 1500, 3000, 6000, 12000, 25000],
  "3":  [810, 1890, 4050, 8100, 16200, 32400, 67500],
  "12": [3000, 7000, 15000, 30000, 60000, 120000, 250000]
}'::jsonb) where key = 'vip_shop';
