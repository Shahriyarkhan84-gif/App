-- Update reminder (owner, 13 Nov 2026): old app versions keep working, and show "A new version is
-- ready" when this build number is higher than their own. Readable by signed-in users through the
-- existing "settings readable" policy; only the owner/admin (service role) changes it.
-- value: { latest_build: int (the apk-build-N number), version: text, url: text|null (download link) }
insert into public.platform_settings (key, value)
values ('app_release', jsonb_build_object('latest_build', 16, 'version', '1.2.0', 'url', null))
on conflict (key) do nothing;
