// A hung third-party API (Clerk, Stripe, Didit, push, email, app-store receipts, ...) must never
// tie up an Edge Function indefinitely. Every plain outbound fetch goes through this instead of the
// bare global `fetch`; LiveKit and Vonage have their own SDK clients and are timed out separately.
const DEFAULT_TIMEOUT_MS = 10_000;

/** `fetch`, but aborted after `timeoutMs` (10s by default) if the other side never answers. On
 * timeout the returned promise rejects with `DOMException('TimeoutError')`, not the plain
 * `AbortError` a caller's own `fetch(..., { signal })` would throw -- callers that distinguish the
 * two (did we abort it, or did it just take too long) should check `.name === 'TimeoutError'`. */
export async function fetchWithTimeout(input: string | URL | Request, init: RequestInit = {}, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Response> {
  return fetch(input, { ...init, signal: init.signal ?? AbortSignal.timeout(timeoutMs) });
}
