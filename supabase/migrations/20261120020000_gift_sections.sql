-- Gift panel tabs (owner, 20 Nov 2026): Popular · Recent · Activity · Fun · Treasure box · Family gifts ·
-- Privilege · Custom · SVIP. Popular and Recent are built by the app; every other tab lists the active gifts
-- whose `section` names it. Fun starts with the playful categories; the other tabs stay empty until the
-- owner chooses their gifts (and, for Family/Privilege/SVIP, who may send them).
alter table public.gift_catalog add column if not exists section text;
alter table public.gift_catalog drop constraint if exists gift_catalog_section_check;
alter table public.gift_catalog add constraint gift_catalog_section_check
  check (section is null or section in ('activity', 'fun', 'treasure', 'family', 'privilege', 'custom', 'svip'));

update public.gift_catalog set section = 'fun'
  where section is null and category in ('Animals', 'Party', 'Music', 'Neon', 'Magic');
