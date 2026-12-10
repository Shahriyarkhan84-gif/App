import { env } from '@/lib/env';

/** The newest app build, set by the owner (or after each APK build) in platform_settings.app_release. */
export type AppRelease = { latest_build: number; version?: string; url?: string | null };

/**
 * This app's build number. GitHub-built APKs get it from EXPO_PUBLIC_APP_BUILD (the workflow run
 * number, the same as the apk-build-N release); null in development, on the website and in builds
 * made before 13 Nov 2026, which therefore never show the reminder.
 */
export function currentBuild(raw: string | undefined = process.env.EXPO_PUBLIC_APP_BUILD): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** True when the server knows a newer build than this one. Old builds keep working; they are only reminded. */
export function updateAvailable(release: Partial<AppRelease> | null | undefined, build: number | null): boolean {
  const latest = Number(release?.latest_build);
  return build !== null && Number.isInteger(latest) && latest > build;
}

/** Where the Update button goes: the link in the setting, else the website's download page. */
export function updateUrl(release: Partial<AppRelease> | null | undefined): string | null {
  // Only a plain https link opens from the update banner (not javascript:, intent: or other schemes).
  if (release?.url && /^https:\/\//i.test(release.url)) return release.url;
  return env.siteUrl ? `${env.siteUrl.replace(/\/$/, '')}/download` : null;
}
