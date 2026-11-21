import type { PostHog, PostHogOptions } from 'posthog-react-native';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { analyticsAllowed, useAnalyticsConsent } from './consent';

/**
 * Website: PostHog (about 760 KB of code) is downloaded only after the page has appeared and the
 * visitor allowed analytics in the cookie banner (owner, 21 Nov 2026: "1 second to load a page").
 * Until then usePostHog() returns undefined, which every caller already handles. The phone app keeps
 * the normal provider (posthog.ts).
 */
const Client = createContext<PostHog | undefined>(undefined);

export function usePostHog() {
  return useContext(Client);
}

export function PostHogProvider({ apiKey, options, children }: {
  apiKey: string;
  options?: PostHogOptions;
  autocapture?: unknown;
  children: ReactNode;
}) {
  const consent = useAnalyticsConsent();
  const [client, setClient] = useState<PostHog | undefined>(undefined);
  const allowed = consent !== undefined && analyticsAllowed(consent);
  // The layout passes a new options object each render; only the first one matters.
  const opts = useRef(options);

  useEffect(() => {
    if (!allowed || client) return;
    let cancelled = false;
    const start = () =>
      import('posthog-react-native')
        .then(({ PostHog: Ctor }) => {
          if (!cancelled) setClient(new Ctor(apiKey, opts.current));
        })
        .catch(() => {});
    // After the page has painted and gone idle, so it never slows the first view.
    const idle = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const t = idle ? idle(start, { timeout: 5000 }) : setTimeout(start, 2500);
    return () => {
      cancelled = true;
      if (!idle) clearTimeout(t as ReturnType<typeof setTimeout>);
    };
  }, [allowed, client, apiKey]);

  return <Client.Provider value={client}>{children}</Client.Provider>;
}
