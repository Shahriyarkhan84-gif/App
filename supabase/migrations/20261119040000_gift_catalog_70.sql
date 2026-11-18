-- 70-gift list (owner, 19 Nov 2026: "Update gift list in the app"; prices from the Gift price list PDF).
-- Every gift gets a category (gift sheet tabs) and an image key (g01 … g70: the 3D picture shipped in the
-- app; older apps keep showing the emoji `icon`). Rows already used by past gifts are updated in place,
-- never deleted: Rose, Heart, Crown (now Gold Crown), Rocket, Palace (now Magic Castle) and Galaxy keep
-- their ids. Chai and Star are not in the new list, so they are switched off (history keeps them).

alter table public.gift_catalog add column if not exists category text;
alter table public.gift_catalog add column if not exists image text;

update public.gift_catalog set name = 'Rose', icon = '🌹', coin_price = 1, category = 'Love', image = 'g01', sort = 1, active = true where id = 1;
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Red Rose Bouquet', '💐', 29, 'Love', 'g02', 2, true
  where not exists (select 1 from public.gift_catalog where image = 'g02');
update public.gift_catalog set name = 'Heart', icon = '❤️', coin_price = 10, category = 'Love', image = 'g03', sort = 3, active = true where id = 3;
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Love Letter', '💌', 19, 'Love', 'g04', 4, true
  where not exists (select 1 from public.gift_catalog where image = 'g04');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Teddy Bear', '🧸', 49, 'Love', 'g05', 5, true
  where not exists (select 1 from public.gift_catalog where image = 'g05');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Chocolate Box', '🍫', 39, 'Love', 'g06', 6, true
  where not exists (select 1 from public.gift_catalog where image = 'g06');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Kiss', '💋', 5, 'Love', 'g07', 7, true
  where not exists (select 1 from public.gift_catalog where image = 'g07');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Cupid Arrow', '🏹', 69, 'Love', 'g08', 8, true
  where not exists (select 1 from public.gift_catalog where image = 'g08');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Diamond', '💎', 199, 'Luxury', 'g09', 9, true
  where not exists (select 1 from public.gift_catalog where image = 'g09');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Diamond Ring', '💍', 299, 'Luxury', 'g10', 10, true
  where not exists (select 1 from public.gift_catalog where image = 'g10');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Diamond Crown', '👑', 1999, 'Luxury', 'g11', 11, true
  where not exists (select 1 from public.gift_catalog where image = 'g11');
update public.gift_catalog set name = 'Gold Crown', icon = '👑', coin_price = 99, category = 'Luxury', image = 'g12', sort = 12, active = true where id = 5;
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Gold Bar', '🪙', 149, 'Luxury', 'g13', 13, true
  where not exists (select 1 from public.gift_catalog where image = 'g13');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Treasure Chest', '📦', 999, 'Luxury', 'g14', 14, true
  where not exists (select 1 from public.gift_catalog where image = 'g14');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Money Rain', '💸', 499, 'Luxury', 'g15', 15, true
  where not exists (select 1 from public.gift_catalog where image = 'g15');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Coin Shower', '🪙', 299, 'Luxury', 'g16', 16, true
  where not exists (select 1 from public.gift_catalog where image = 'g16');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Super Car', '🏎️', 2999, 'Rides', 'g17', 17, true
  where not exists (select 1 from public.gift_catalog where image = 'g17');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Luxury Car', '🚘', 1999, 'Rides', 'g18', 18, true
  where not exists (select 1 from public.gift_catalog where image = 'g18');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Sports Bike', '🏍️', 999, 'Rides', 'g19', 19, true
  where not exists (select 1 from public.gift_catalog where image = 'g19');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Limousine', '🚖', 1499, 'Rides', 'g20', 20, true
  where not exists (select 1 from public.gift_catalog where image = 'g20');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Private Jet', '✈️', 4999, 'Rides', 'g21', 21, true
  where not exists (select 1 from public.gift_catalog where image = 'g21');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Helicopter', '🚁', 2499, 'Rides', 'g22', 22, true
  where not exists (select 1 from public.gift_catalog where image = 'g22');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Luxury Yacht', '🛥️', 5999, 'Rides', 'g23', 23, true
  where not exists (select 1 from public.gift_catalog where image = 'g23');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Cruise Ship', '🚢', 9999, 'Rides', 'g24', 24, true
  where not exists (select 1 from public.gift_catalog where image = 'g24');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Hot Air Balloon', '🎈', 399, 'Rides', 'g25', 25, true
  where not exists (select 1 from public.gift_catalog where image = 'g25');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Birthday Cake', '🎂', 199, 'Party', 'g26', 26, true
  where not exists (select 1 from public.gift_catalog where image = 'g26');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Party Popper', '🎉', 9, 'Party', 'g27', 27, true
  where not exists (select 1 from public.gift_catalog where image = 'g27');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Fireworks', '🎆', 299, 'Party', 'g28', 28, true
  where not exists (select 1 from public.gift_catalog where image = 'g28');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Confetti Blast', '🎊', 49, 'Party', 'g29', 29, true
  where not exists (select 1 from public.gift_catalog where image = 'g29');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Champagne', '🍾', 149, 'Party', 'g30', 30, true
  where not exists (select 1 from public.gift_catalog where image = 'g30');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Golden Lion', '🦁', 3999, 'Animals', 'g31', 31, true
  where not exists (select 1 from public.gift_catalog where image = 'g31');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'White Tiger', '🐅', 2999, 'Animals', 'g32', 32, true
  where not exists (select 1 from public.gift_catalog where image = 'g32');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Panda', '🐼', 199, 'Animals', 'g33', 33, true
  where not exists (select 1 from public.gift_catalog where image = 'g33');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Unicorn', '🦄', 1999, 'Animals', 'g34', 34, true
  where not exists (select 1 from public.gift_catalog where image = 'g34');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Phoenix', '🔥', 6999, 'Animals', 'g35', 35, true
  where not exists (select 1 from public.gift_catalog where image = 'g35');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Golden Dragon', '🐉', 9999, 'Animals', 'g36', 36, true
  where not exists (select 1 from public.gift_catalog where image = 'g36');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Butterfly', '🦋', 29, 'Animals', 'g37', 37, true
  where not exists (select 1 from public.gift_catalog where image = 'g37');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Eagle', '🦅', 599, 'Animals', 'g38', 38, true
  where not exists (select 1 from public.gift_catalog where image = 'g38');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Peacock', '🦚', 799, 'Animals', 'g39', 39, true
  where not exists (select 1 from public.gift_catalog where image = 'g39');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Dolphin', '🐬', 399, 'Animals', 'g40', 40, true
  where not exists (select 1 from public.gift_catalog where image = 'g40');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Shooting Star', '⭐', 49, 'Space', 'g41', 41, true
  where not exists (select 1 from public.gift_catalog where image = 'g41');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Moon', '🌙', 299, 'Space', 'g42', 42, true
  where not exists (select 1 from public.gift_catalog where image = 'g42');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Planet Earth', '🌍', 999, 'Space', 'g43', 43, true
  where not exists (select 1 from public.gift_catalog where image = 'g43');
update public.gift_catalog set name = 'Galaxy', icon = '🌌', coin_price = 4999, category = 'Space', image = 'g44', sort = 44, active = true where id = 8;
update public.gift_catalog set name = 'Rocket', icon = '🚀', coin_price = 499, category = 'Space', image = 'g45', sort = 45, active = true where id = 6;
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Astronaut', '👨‍🚀', 1499, 'Space', 'g46', 46, true
  where not exists (select 1 from public.gift_catalog where image = 'g46');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Magic Wand', '🪄', 99, 'Magic', 'g47', 47, true
  where not exists (select 1 from public.gift_catalog where image = 'g47');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Crystal Ball', '🔮', 399, 'Magic', 'g48', 48, true
  where not exists (select 1 from public.gift_catalog where image = 'g48');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Fairy Wings', '🧚', 599, 'Magic', 'g49', 49, true
  where not exists (select 1 from public.gift_catalog where image = 'g49');
update public.gift_catalog set name = 'Magic Castle', icon = '🏰', coin_price = 999, category = 'Magic', image = 'g50', sort = 50, active = true where id = 7;
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Royal Throne', '👑', 4999, 'Royal', 'g51', 51, true
  where not exists (select 1 from public.gift_catalog where image = 'g51');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'King''s Sword', '⚔️', 1299, 'Royal', 'g52', 52, true
  where not exists (select 1 from public.gift_catalog where image = 'g52');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Queen''s Crown', '👸', 2999, 'Royal', 'g53', 53, true
  where not exists (select 1 from public.gift_catalog where image = 'g53');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Golden Shield', '🛡️', 899, 'Royal', 'g54', 54, true
  where not exists (select 1 from public.gift_catalog where image = 'g54');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Victory Trophy', '🏆', 699, 'Royal', 'g55', 55, true
  where not exists (select 1 from public.gift_catalog where image = 'g55');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Guitar', '🎸', 199, 'Music', 'g56', 56, true
  where not exists (select 1 from public.gift_catalog where image = 'g56');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Piano', '🎹', 899, 'Music', 'g57', 57, true
  where not exists (select 1 from public.gift_catalog where image = 'g57');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Microphone', '🎤', 99, 'Music', 'g58', 58, true
  where not exists (select 1 from public.gift_catalog where image = 'g58');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Music Stage', '🎵', 2999, 'Music', 'g59', 59, true
  where not exists (select 1 from public.gift_catalog where image = 'g59');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Spotlight', '💡', 149, 'Music', 'g60', 60, true
  where not exists (select 1 from public.gift_catalog where image = 'g60');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Neon Heart', '💙', 19, 'Neon', 'g61', 61, true
  where not exists (select 1 from public.gift_catalog where image = 'g61');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Neon Butterfly', '✨', 59, 'Neon', 'g62', 62, true
  where not exists (select 1 from public.gift_catalog where image = 'g62');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Neon Planet', '🪐', 499, 'Neon', 'g63', 63, true
  where not exists (select 1 from public.gift_catalog where image = 'g63');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Neon Crown', '👑', 999, 'Neon', 'g64', 64, true
  where not exists (select 1 from public.gift_catalog where image = 'g64');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Diamond Storm', '💎', 14999, 'Legend', 'g65', 65, true
  where not exists (select 1 from public.gift_catalog where image = 'g65');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Infinity', '♾️', 19999, 'Legend', 'g66', 66, true
  where not exists (select 1 from public.gift_catalog where image = 'g66');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Creator Trophy', '🏆', 9999, 'Legend', 'g67', 67, true
  where not exists (select 1 from public.gift_catalog where image = 'g67');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'VIP Crown', '👑', 29999, 'Legend', 'g68', 68, true
  where not exists (select 1 from public.gift_catalog where image = 'g68');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'Stream King', '👑', 49999, 'Legend', 'g69', 69, true
  where not exists (select 1 from public.gift_catalog where image = 'g69');
insert into public.gift_catalog (name, icon, coin_price, category, image, sort, active)
  select 'ZYNALIVE Ultimate Galaxy', '🌌', 99999, 'Legend', 'g70', 70, true
  where not exists (select 1 from public.gift_catalog where image = 'g70');

-- Not in the new list: switched off, not deleted.
update public.gift_catalog set active = false where id in (2, 4) and image is null;
