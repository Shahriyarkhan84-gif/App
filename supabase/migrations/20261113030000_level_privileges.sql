-- Level privileges shown on the Wealth Level and Host Level pages. The owner adds or edits them
-- (admin: set_platform_setting('level_privileges', ...)); signed-in users can read platform_settings.
-- Each item: from (first level that has it), title, body, badge ('vip' | 'level'), optional href
-- (an in-app route), optional soon (true until the benefit is live).
insert into public.platform_settings (key, value)
values ('level_privileges', '{
  "wealth": [
    {"from": 1, "title": "Purchase VIP", "body": "Get VIP for more perks in live rooms.", "badge": "vip", "href": "/svip"},
    {"from": 1, "title": "Wealth badge", "body": "Your level badge in live rooms.", "badge": "level", "soon": true}
  ],
  "host": [
    {"from": 1, "title": "Host badge", "body": "Your level badge when you go live.", "badge": "level", "soon": true},
    {"from": 1, "title": "Creator Center", "body": "Your earnings, live history and tools.", "badge": "level", "href": "/host/dashboard"}
  ]
}')
on conflict (key) do nothing;
