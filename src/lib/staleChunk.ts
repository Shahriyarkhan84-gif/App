/**
 * After a new website deploy, a page that was already open still asks for the old route files
 * (e.g. /_expo/static/js/web/settings-<old hash>.js), which no longer exist. Browsers word that
 * failure differently; this spots all of them so the app can reload onto the new version.
 */
export function isStaleChunkError(error: unknown): boolean {
  const msg = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? '');
  return /Loading module .* failed|Loading chunk [\w-]+ failed|ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(msg);
}

const KEY = 'zyna.staleReloadAt';
const BUST = '_v';

/** The same address with a fresh `_v=` value, so the browser can't answer with a cached old page. */
export function freshUrl(href: string, now = Date.now()): string {
  const u = new URL(href);
  u.searchParams.set(BUST, String(now));
  return u.toString();
}

/** Loads the newest version of this page now (also used by the "Reload" button). */
export function hardReload(now = Date.now()) {
  if (typeof window === 'undefined' || !window.location) return;
  window.location.replace(freshUrl(window.location.href, now));
}

/** Reload by itself at most once a minute, so a real outage can't loop the page. Returns true if it reloaded. */
export function reloadForNewVersion(now = Date.now()): boolean {
  if (typeof window === 'undefined' || !window.location) return false;
  try {
    const last = Number(window.sessionStorage.getItem(KEY) ?? 0);
    if (now - last < 60_000) return false;
    window.sessionStorage.setItem(KEY, String(now));
  } catch {
    return false; // no storage: don't risk a loop
  }
  hardReload(now);
  return true;
}

/** After such a reload, take the `_v=` value back out of the address bar. */
export function cleanReloadMarker() {
  if (typeof window === 'undefined' || !window.location || !window.history?.replaceState) return;
  const u = new URL(window.location.href);
  if (!u.searchParams.has(BUST)) return;
  u.searchParams.delete(BUST);
  window.history.replaceState(window.history.state, '', u.toString());
}
