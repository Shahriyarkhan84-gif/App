// deno test --allow-read --allow-env supabase/functions/_shared/http_test.ts
import { fetchWithTimeout } from './http.ts';

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

Deno.test('resolves normally when the call finishes well inside the timeout', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response('ok'))) as typeof fetch;
  try {
    const res = await fetchWithTimeout('https://example.test/fast', {}, 1000);
    assert(await res.text() === 'ok', 'expected the stubbed response body');
  } finally {
    globalThis.fetch = realFetch;
  }
});

Deno.test('rejects with a TimeoutError once the deadline passes', async () => {
  const realFetch = globalThis.fetch;
  // A fetch that only settles when its own signal aborts -- stands in for a server that never answers.
  globalThis.fetch = ((_input: unknown, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject((init.signal as AbortSignal).reason));
    })) as typeof fetch;
  try {
    let threw: unknown;
    try {
      await fetchWithTimeout('https://example.test/slow', {}, 20);
    } catch (e) {
      threw = e;
    }
    assert(threw instanceof DOMException && threw.name === 'TimeoutError', `expected a TimeoutError, got ${threw}`);
  } finally {
    globalThis.fetch = realFetch;
  }
});

Deno.test('an explicit caller signal is respected instead of the default timeout', async () => {
  const realFetch = globalThis.fetch;
  let sawSignal: AbortSignal | undefined;
  globalThis.fetch = ((_input: unknown, init?: RequestInit) => {
    sawSignal = init?.signal ?? undefined;
    return Promise.resolve(new Response('ok'));
  }) as typeof fetch;
  try {
    const controller = new AbortController();
    await fetchWithTimeout('https://example.test/explicit-signal', { signal: controller.signal }, 1000);
    assert(sawSignal === controller.signal, 'expected the caller-supplied signal to be passed through unchanged');
  } finally {
    globalThis.fetch = realFetch;
  }
});
