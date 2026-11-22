-- Second sheet of the owner's picture frames (22 Nov 2026): seven VIP / SVIP frames.
-- Off sale at a placeholder price of 1 until the owner prices them in Admin → Frames.
insert into public.frame_catalog (id, name, style, coin_price, duration_days, active, sort) values
  ('pic_vip_gold_wings', 'VIP Gold Wings', '{"image": "vip_gold_wings", "colors": ["#FDE68A", "#F59E0B"], "glow": "#F59E0B", "icon": null}', 1, 30, false, 15),
  ('pic_vip_violet', 'VIP Violet', '{"image": "vip_violet", "colors": ["#C084FC", "#7C3AED"], "glow": "#A855F7", "icon": null}', 1, 30, false, 16),
  ('pic_svip_gold_wings', 'SVIP Gold Wings', '{"image": "svip_gold_wings", "colors": ["#FDE68A", "#D97706"], "glow": "#F59E0B", "icon": null}', 1, 30, false, 17),
  ('pic_svip_roses', 'SVIP Roses', '{"image": "svip_roses", "colors": ["#E879F9", "#A855F7"], "glow": "#C026D3", "icon": null}', 1, 30, false, 18),
  ('pic_vip_fire_wings', 'VIP Fire Wings', '{"image": "vip_fire_wings", "colors": ["#FB923C", "#A855F7"], "glow": "#F97316", "icon": null}', 1, 30, false, 19),
  ('pic_svip_headphones', 'SVIP Headphones', '{"image": "svip_headphones", "colors": ["#818CF8", "#7C3AED"], "glow": "#6366F1", "icon": null}', 1, 30, false, 20),
  ('pic_zynalive_gold', 'Zynalive Gold', '{"image": "zynalive_gold", "colors": ["#FDE68A", "#B45309"], "glow": "#D97706", "icon": null}', 1, 30, false, 21)
on conflict (id) do nothing;
