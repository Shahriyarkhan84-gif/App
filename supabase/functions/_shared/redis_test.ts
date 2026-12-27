// deno test supabase/functions/_shared/redis_test.ts
import { cachedRead, windowSeconds } from './redis.ts';

function assertEquals(actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) throw new Error(`expected ${e}, got ${a}`);
}

Deno.test('windowSeconds parses "<n> <unit>"', () => {
  assertEquals(windowSeconds('5 m'), 300);
  assertEquals(windowSeconds('2 h'), 7200);
  assertEquals(windowSeconds('30 s'), 30);
});

Deno.test('cachedRead: without Upstash configured, always loads fresh (never silently serves nothing)', async () => {
  let calls = 0;
  const value = await cachedRead('k', 60, async () => {
    calls++;
    return { gifts: ['rose'] };
  });
  assertEquals(value, { gifts: ['rose'] });
  assertEquals(calls, 1);
  // A second call, same key: still loads fresh -- there's no cache without Upstash, so a miss
  // never means "serve stale/empty", it means "ask the database".
  await cachedRead('k', 60, async () => {
    calls++;
    return { gifts: ['rose'] };
  });
  assertEquals(calls, 2);
});
