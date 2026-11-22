-- Picture frames from the owner's own artwork (22 Nov 2026): five frames drawn from pictures
-- bundled in the app (style.image; see src/lib/frameArt.ts). They start OFF SALE with a
-- placeholder price of 1: the owner sets the real price in Admin → Frames and turns each one on.
-- colors/glow stay as the ring an older app draws when it doesn't know the picture.
insert into public.frame_catalog (id, name, style, coin_price, duration_days, active, sort) values
  ('pic_vip_rose', 'VIP Rose', '{"image": "vip_rose", "colors": ["#FBBF24", "#A855F7"], "glow": "#A855F7", "icon": null}', 1, 30, false, 10),
  ('pic_butterfly', 'Butterfly', '{"image": "butterfly", "colors": ["#C084FC", "#7C3AED"], "glow": "#A855F7", "icon": null}', 1, 30, false, 11),
  ('pic_wings_vip', 'Golden Wings', '{"image": "wings_vip", "colors": ["#FDE68A", "#F59E0B"], "glow": "#F59E0B", "icon": null}', 1, 30, false, 12),
  ('pic_hearts', 'Hearts & Rose', '{"image": "hearts", "colors": ["#F472B6", "#A855F7"], "glow": "#EC4899", "icon": null}', 1, 30, false, 13),
  ('pic_headphones', 'Headphones', '{"image": "headphones", "colors": ["#A78BFA", "#6366F1"], "glow": "#8B5CF6", "icon": null}', 1, 30, false, 14)
on conflict (id) do nothing;
