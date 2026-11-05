/** What Clerk tells us about where a session was last used (SessionActivity). */
export type DeviceActivity = { browserName?: string; deviceType?: string; isMobile?: boolean; city?: string; country?: string };

/** "Android phone", "Chrome on Windows", "iPhone"… for Account management → Signed in on. */
export function deviceName(a: DeviceActivity | null | undefined): string {
  if (!a) return 'Unknown device';
  const type = a.deviceType?.trim();
  const browser = a.browserName?.trim();
  // The app itself reports no browser (or "okhttp"/"Expo"), so name the phone.
  const isApp = !browser || /okhttp|expo|cfnetwork|dalvik/i.test(browser);
  if (isApp) {
    if (type && /iphone|ipad/i.test(type)) return type;
    if (type && /android/i.test(type)) return 'Android phone';
    return a.isMobile ? 'Phone' : type || 'Unknown device';
  }
  return type ? `${browser} on ${type}` : browser;
}

/** "This device · Karachi" / "Active 2 h ago · Lahore, PK". */
export function deviceDetail(a: DeviceActivity | null | undefined, lastActiveAt: Date, current: boolean, now = Date.now()): string {
  const place = [a?.city, a?.country].filter(Boolean).join(', ');
  const mins = Math.max(0, Math.round((now - lastActiveAt.getTime()) / 60000));
  const when = current ? 'This device'
    : mins < 2 ? 'Active now'
    : mins < 60 ? `Active ${mins} min ago`
    : mins < 60 * 24 ? `Active ${Math.round(mins / 60)} h ago`
    : `Active ${Math.round(mins / (60 * 24))} d ago`;
  return place ? `${when} · ${place}` : when;
}
