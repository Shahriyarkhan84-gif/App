-- SVIP levels (owner, 22 Nov 2026, second change): 7 levels, unlocked at 20,000 coins sent and every
-- further 20,000 (20K, 40K, 60K, 80K, 100K, 120K, 140K).
insert into public.platform_settings (key, value)
values ('svip_levels', '[20000, 40000, 60000, 80000, 100000, 120000, 140000]')
on conflict (key) do update set value = excluded.value;
alter table public.frame_catalog drop constraint if exists frame_catalog_min_svip_check;
alter table public.frame_catalog add constraint frame_catalog_min_svip_check check (min_svip between 0 and 7);
