import { Ratelimit } from 'npm:@upstash/ratelimit@2';
import { Redis } from 'npm:@upstash/redis@1';

import { HttpError } from './cors.ts';
import { adminClient } from './supabase.ts';

let redis: Redis | null | undefined;

/** Upstash Redis over REST, or null when UPSTASH_* env vars aren't set. */
export function getRedis(): Redis | null {
  if (redis !== undefined) return redis;
  const url = Deno.env.get('UPSTASH_REDIS_REST_URL');
  const token = Deno.env.get('UPSTASH_REDIS_REST_TOKEN');
  redis = url && token ? new Redis({ url, token }) : null;
  return redis;
}

const limiters = new Map<string, Ratelimit>();

// Circuit breaker for Upstash (resilience audit, 29 Dec 2026): without this, every single call hits
// Upstash and pays its full timeout before falling back to Postgres, even during a sustained outage.
// After 5 consecutive failures this isolate stops trying Upstash for a cooldown window and goes
// straight to the Postgres fallback; one call after the window probes Upstash again and, on
// success, closes the breaker. Lives in module memory only (no new table, no owner approval
// needed) -- each fresh isolate starts closed, which is the safe default.
let upstashFailures = 0;
let upstashOpenUntil = 0;
const BREAKER_THRESHOLD = 5;
const BREAKER_COOLDOWN_MS = 30_000;

function upstashBreakerOpen(): boolean {
  if (upstashFailures < BREAKER_THRESHOLD) return false;
  if (Date.now() >= upstashOpenUntil) return false; // cooldown elapsed: let the next call probe it
  return true;
}
function recordUpstashResult(ok: boolean) {
  if (ok) { upstashFailures = 0; return; }
  upstashFailures++;
  if (upstashFailures >= BREAKER_THRESHOLD) upstashOpenUntil = Date.now() + BREAKER_COOLDOWN_MS;
}

type Window = `${number} ${'s' | 'm' | 'h'}`;

/** "5 m" -> 300 */
export function windowSeconds(window: Window): number {
  const [n, unit] = window.split(' ');
  return Number(n) * (unit === 'h' ? 3600 : unit === 'm' ? 60 : 1);
}

/** Fixed-window counter in Postgres (`internal_rate_limit`): used without Upstash or when it fails. */
async function postgresLimit(action: string, userId: string, limit: number, window: Window, failClosed?: boolean) {
  const { data, error } = await adminClient().rpc('internal_rate_limit', {
    p_key: `${action}:${userId}`, p_limit: limit, p_window_seconds: windowSeconds(window),
  });
  // If the counter itself fails, don't block real users, except on actions that cost money
  // (failClosed). Before its migration is applied (function missing) everything stays open.
  if (error) {
    console.error('rate limit fallback failed', error.message);
    if (failClosed && error.code !== 'PGRST202') throw new HttpError(503, 'rate_limit_unavailable', 'Please try again in a minute.');
  }
  else if (data === false) throw new HttpError(429, 'rate_limited', 'Too many requests, slow down');
}

/**
 * Sliding-window rate limit per user + action (Upstash). Without Upstash, or when Upstash errors
 * (down, or a token without script permission: NOPERM evalsha), it falls back to the Postgres
 * counter, so limits never silently switch off and an Upstash problem never breaks the request.
 */
export async function rateLimit(action: string, userId: string, limit: number, window: Window, opts: { failClosed?: boolean } = {}) {
  const r = getRedis();
  if (!r || upstashBreakerOpen()) return postgresLimit(action, userId, limit, window, opts.failClosed);
  const key = `${action}:${limit}:${window}`;
  let limiter = limiters.get(key);
  if (!limiter) {
    limiter = new Ratelimit({ redis: r, limiter: Ratelimit.slidingWindow(limit, window), prefix: `rl:${action}` });
    limiters.set(key, limiter);
  }
  let success: boolean;
  try {
    ({ success } = await limiter.limit(userId));
    recordUpstashResult(true);
  } catch (e) {
    recordUpstashResult(false);
    console.error('upstash rate limit failed, using postgres', e instanceof Error ? e.message : String(e));
    return postgresLimit(action, userId, limit, window, opts.failClosed);
  }
  if (!success) throw new HttpError(429, 'rate_limited', 'Too many requests, slow down');
}

/**
 * Read-through cache for data that's asked for again and again and changes rarely (gift list,
 * host profiles, the live room list, leaderboards): try Redis first, run `load()` on a miss or
 * when Upstash is down/unset, and cache the result for `ttlSeconds` (a short, "sensible" expiry --
 * a stale read for up to that long is fine for display data). Never use this for money: balances,
 * prices actually charged, and purchase/payout results always come straight from Postgres through
 * their own `security definer` RPCs, never through here.
 */
export async function cachedRead<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  const r = getRedis();
  if (!r || upstashBreakerOpen()) return load();
  try {
    const cached = await r.get<T>(key);
    recordUpstashResult(true);
    if (cached !== null && cached !== undefined) return cached;
  } catch (e) {
    recordUpstashResult(false);
    console.error('cache read failed, loading from the database', key, e instanceof Error ? e.message : String(e));
  }
  const fresh = await load();
  try {
    await r.set(key, fresh, { ex: ttlSeconds });
  } catch (e) {
    console.error('cache write failed (serving the fresh read anyway)', key, e instanceof Error ? e.message : String(e));
  }
  return fresh;
}
