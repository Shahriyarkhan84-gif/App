import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

/**
 * Analytics consent (docs/legal/04-cookie-consent.md). Sign-in cookies are strictly necessary and
 * need no consent. PostHog analytics needs it:
 *  - Web: off until the visitor taps Accept in the cookie banner.
 *  - Phone app: on by default, with an off switch in Settings → Privacy ("Usage analytics").
 * Stored on the device; re-applied after sign-out (PostHog reset() clears its own opt-in flag).
 */
export type AnalyticsConsent = 'granted' | 'denied';
const KEY = 'zl.analytics-consent.v1';
export const ANALYTICS_DEFAULT_ON = Platform.OS !== 'web';

const listeners = new Set<(v: AnalyticsConsent | null) => void>();
let cached: AnalyticsConsent | null | undefined;

export async function readConsent(): Promise<AnalyticsConsent | null> {
  if (cached !== undefined) return cached;
  try {
    const v = await AsyncStorage.getItem(KEY);
    cached = v === 'granted' || v === 'denied' ? v : null;
  } catch {
    cached = null;
  }
  return cached;
}

export async function setConsent(v: AnalyticsConsent) {
  cached = v;
  try { await AsyncStorage.setItem(KEY, v); } catch { /* storage blocked: keep the in-memory choice */ }
  listeners.forEach((l) => l(v));
}

/** Whether analytics may run, given the stored choice (null = not asked yet). */
export function analyticsAllowed(v: AnalyticsConsent | null) {
  return v === 'granted' || (v === null && ANALYTICS_DEFAULT_ON);
}

/** The stored choice; `undefined` while loading, `null` when the person hasn't chosen yet. */
export function useAnalyticsConsent() {
  const [value, setValue] = useState<AnalyticsConsent | null | undefined>(cached);
  useEffect(() => {
    let alive = true;
    void readConsent().then((v) => { if (alive) setValue(v); });
    listeners.add(setValue);
    return () => { alive = false; listeners.delete(setValue); };
  }, []);
  return value;
}
