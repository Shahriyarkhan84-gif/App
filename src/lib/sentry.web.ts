/**
 * Website: Sentry loads after the page has appeared instead of before it (about 2 MB of code, half the
 * startup download; owner, 21 Nov 2026: "1 second to load a page"). Calls made before it has loaded are
 * queued and replayed. The phone app keeps the normal import (sentry.ts).
 */
import { env } from './env';

type SentryModule = typeof import('@sentry/react-native');
let mod: SentryModule | null = null;
const queue: ((s: SentryModule) => void)[] = [];
const run = (fn: (s: SentryModule) => void) => (mod ? fn(mod) : void queue.push(fn));

export function initSentry() {
  if (!env.sentryDsn || __DEV__ || typeof window === 'undefined') return;
  const start = () =>
    import('@sentry/react-native')
      .then((s) => {
        s.init({ dsn: env.sentryDsn, tracesSampleRate: 0.2, sendDefaultPii: false, enabled: true });
        mod = s;
        queue.splice(0).forEach((fn) => fn(s));
      })
      .catch(() => {});
  // After the first paint and idle time, so it never competes with the page itself.
  const idle = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  const later = () => {
    if (idle) idle(start, { timeout: 4000 });
    else setTimeout(start, 2000);
  };
  if (document.readyState === 'complete') later();
  else window.addEventListener('load', later, { once: true });
}

/** The few Sentry calls the app makes; safe to call before Sentry has loaded. */
export const Sentry = {
  setUser: (user: { id: string } | null) => run((s) => s.setUser(user)),
  captureException: (e: unknown) => run((s) => void s.captureException(e)),
  /** The phone app wraps the root for touch and navigation breadcrumbs; the website doesn't need it. */
  wrap: <T>(component: T): T => component,
};
