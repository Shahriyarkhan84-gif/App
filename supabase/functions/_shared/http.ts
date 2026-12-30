/**
 * `fetch` with a hard time limit (resilience audit, 29 Dec 2026): every third-party call used to
 * rely on the platform's own default, which can hang far longer than a user will wait (or forever,
 * on some runtimes). This changes nothing about *whether* to retry -- callers keep their own retry
 * or no-retry behaviour; it only makes sure a slow or stuck peer eventually fails instead of
 * hanging the request.
 */
export async function fetchTimeout(input: string | URL, init: RequestInit = {}, ms = 10_000): Promise<Response> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  init.signal?.addEventListener('abort', onAbort);
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (e) {
    if (controller.signal.aborted) throw new Error('upstream_timeout');
    throw e;
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', onAbort);
  }
}
