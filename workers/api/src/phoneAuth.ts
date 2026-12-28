// Phone sign-in on Cloudflare (owner, 27 Dec 2026): Didit's Phone Verification API sends and
// checks the code; once it's approved, the matching Clerk account is found or created and a
// one-minute sign-in ticket is returned, same contract as the existing Vonage-backed
// supabase/functions/phone-otp (the app redeems it with signIn.create({ strategy: 'ticket' })).
// D1 holds the profile, R2 holds photos -- both already wired up for every other Phase 1 endpoint
// in this Worker.
//
// Didit's check is keyed by the phone number itself (like Twilio Verify before it), so there's
// nothing to sign and verify between the two calls -- verification_id is optional and only
// disambiguates concurrent pending verifications for the same number.
import { createProfile } from './index';
import type { Env } from './env';
import { ApiError } from './errors';
import { isE164, phoneUsername } from './phone';

const UNAVAILABLE = new ApiError(502, 'phone_unavailable', 'Phone codes are not available right now.');

/** Throws rate_limited once `limit` rows of this kind exist for this phone within `windowMinutes`.
 * Also prunes rows older than the window so the table doesn't grow without bound. */
async function rateLimit(env: Env, phone: string, kind: 'send' | 'verify', limit: number, windowMinutes: number) {
  const since = new Date(Date.now() - windowMinutes * 60_000).toISOString();
  await env.DB.prepare('DELETE FROM phone_otp_attempts WHERE phone = ? AND kind = ? AND created_at < ?').bind(phone, kind, since).run();
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM phone_otp_attempts WHERE phone = ? AND kind = ? AND created_at >= ?').bind(phone, kind, since).first<{ n: number }>();
  if ((row?.n ?? 0) >= limit) throw new ApiError(429, 'rate_limited', 'Too many codes. Please wait a few minutes.');
  await env.DB.prepare('INSERT INTO phone_otp_attempts (phone, kind) VALUES (?, ?)').bind(phone, kind).run();
}

const PKT_OFFSET_MS = 5 * 60 * 60_000; // Pakistan Standard Time, UTC+5, no DST

/** The next 00:00 (midnight) Pakistan time strictly after `now`, as a UTC Date. Owner diagram,
 * 28 Dec 2026: this was wrongly noon (12:00 PM) PKT until then -- the diagram and message both say
 * midnight, same reset point id-sign-in and the email-sign-in guard use on Supabase. */
export function nextMidnightPKT(now: Date): Date {
  const pkt = new Date(now.getTime() + PKT_OFFSET_MS);
  const midnightPktToday = Date.UTC(pkt.getUTCFullYear(), pkt.getUTCMonth(), pkt.getUTCDate(), 0, 0, 0);
  const midnightUtc = midnightPktToday - PKT_OFFSET_MS;
  return new Date(midnightUtc > now.getTime() ? midnightUtc : midnightUtc + 24 * 60 * 60_000);
}

/** 5 requests-or-wrong-codes then blocked until the next midnight PKT (owner diagram, 27 Dec
 * 2026; reset time corrected 28 Dec 2026) -- a fixed daily reset, not a rolling window. Call on
 * every OTP request and every wrong code; call resetLoginAttempts on a successful sign-in. Same
 * code as the Supabase-side lockout (private.login_attempt_reserve) so the app's error map needs
 * only one entry. */
const BLOCKED = new ApiError(429, 'blocked_until_midnight_pkt', 'Too many login attempts. Please try again after 12:00 AM Pakistan time.');

async function checkLoginBlock(env: Env, phone: string): Promise<void> {
  const row = await env.DB.prepare('SELECT blocked_until FROM phone_login_block WHERE phone = ?').bind(phone).first<{ blocked_until: string | null }>();
  if (row?.blocked_until && new Date(row.blocked_until) > new Date()) throw BLOCKED;
}

/** Counts one request-or-wrong-code try; blocks until the next midnight PKT once it reaches 5. */
async function recordLoginTry(env: Env, phone: string): Promise<void> {
  const row = await env.DB.prepare('SELECT tries FROM phone_login_block WHERE phone = ?').bind(phone).first<{ tries: number }>();
  const tries = (row?.tries ?? 0) + 1;
  const blockedUntil = tries >= 5 ? nextMidnightPKT(new Date()).toISOString() : null;
  await env.DB.prepare('INSERT INTO phone_login_block (phone, tries, blocked_until) VALUES (?, ?, ?) ON CONFLICT (phone) DO UPDATE SET tries = excluded.tries, blocked_until = excluded.blocked_until')
    .bind(phone, tries, blockedUntil).run();
  if (blockedUntil) throw BLOCKED;
}

async function checkAndCountLoginAttempt(env: Env, phone: string): Promise<void> {
  await checkLoginBlock(env, phone);
  await recordLoginTry(env, phone);
}

async function resetLoginAttempts(env: Env, phone: string): Promise<void> {
  await env.DB.prepare('DELETE FROM phone_login_block WHERE phone = ?').bind(phone).run();
}

const DIDIT_BASE = 'https://verification.didit.me/v3/phone';

function diditHeaders(env: Env): HeadersInit {
  if (!env.DIDIT_API_KEY) {
    console.error('didit auth not configured: set DIDIT_API_KEY');
    throw UNAVAILABLE;
  }
  return { 'x-api-key': env.DIDIT_API_KEY, 'Content-Type': 'application/json' };
}

export async function sendPhoneCode(env: Env, phoneInput: unknown, channelInput?: unknown): Promise<{ ok: true }> {
  const phone = isE164(phoneInput);
  const channel = channelInput === 'whatsapp' ? 'whatsapp' : 'sms';
  await checkAndCountLoginAttempt(env, phone);
  await rateLimit(env, phone, 'send', 5, 60);
  const res = await fetch(`${DIDIT_BASE}/send/`, {
    method: 'POST',
    headers: diditHeaders(env),
    body: JSON.stringify({ phone_number: phone, options: { preferred_channel: channel } }),
  }).catch((e) => { console.error('didit send threw', e instanceof Error ? e.message : String(e)); throw UNAVAILABLE; });
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { code?: string } | null;
    if (res.status === 429) throw new ApiError(429, 'rate_limited', 'Too many codes. Please wait a few minutes.');
    if (body?.code === 'phone_destination_unsupported') throw new ApiError(400, 'invalid_phone', 'Phone codes are not available for this number.');
    if (res.status === 502) throw UNAVAILABLE;
    console.error('didit send failed', res.status, body);
    throw UNAVAILABLE;
  }
  return { ok: true };
}

export async function verifyPhoneCode(env: Env, phoneInput: unknown, codeInput: unknown): Promise<{ ticket: string }> {
  const phone = isE164(phoneInput);
  if (typeof codeInput !== 'string' || !/^\d{4,10}$/.test(codeInput)) throw new ApiError(400, 'wrong_code', 'That code is not right.');
  await checkLoginBlock(env, phone);
  await rateLimit(env, phone, 'verify', 10, 15);

  const checkRes = await fetch(`${DIDIT_BASE}/check/`, {
    method: 'POST',
    headers: diditHeaders(env),
    body: JSON.stringify({ phone_number: phone, code: codeInput }),
  }).catch((e) => { console.error('didit check threw', e instanceof Error ? e.message : String(e)); throw UNAVAILABLE; });
  const checked = await checkRes.json().catch(() => null) as { status?: string; code?: string } | null;
  if (!checkRes.ok) {
    if (checkRes.status === 410 || checked?.code === 'expired') throw new ApiError(400, 'code_expired', 'Please request a new code.');
    if (checkRes.status === 502) throw UNAVAILABLE;
    console.error('didit check failed', checkRes.status, checked);
    throw UNAVAILABLE;
  }
  if (checked?.status !== 'Approved') { await recordLoginTry(env, phone); throw new ApiError(400, 'wrong_code', 'That code is not right.'); }
  await resetLoginAttempts(env, phone);

  // The number is proven. Find its Clerk account, or create one for a new number.
  const clerk = (path: string, init?: RequestInit) =>
    fetch(`https://api.clerk.com/v1${path}`, { ...init, headers: { Authorization: `Bearer ${env.CLERK_SECRET_KEY}`, 'Content-Type': 'application/json' } });
  const found = await clerk(`/users?phone_number=${encodeURIComponent(phone)}&limit=2`);
  if (!found.ok) { console.error('clerk lookup failed', found.status); throw new ApiError(502, 'auth_provider_error', 'Sign-in is not available right now. Please try again.'); }
  const users = await found.json() as { id: string; two_factor_enabled?: boolean }[];
  let userId = users[0]?.id ?? null;

  if (userId) {
    if (users[0].two_factor_enabled) throw new ApiError(403, 'use_email_sign_in', 'This account uses two-step verification. Please sign in with email and password.');
    const p = await env.DB.prepare('SELECT status, deleted_at FROM profiles WHERE id = ?').bind(userId).first<{ status: string; deleted_at: string | null }>();
    if (p?.deleted_at || p?.status === 'banned') throw new ApiError(403, 'account_restricted', 'This account is restricted. Please contact support.');
  } else {
    // Phone numbers added through Clerk's backend count as verified; the code above proved it.
    // This Clerk instance requires email_address, username, first_name and last_name on every
    // user, so a phone-only sign-up must synthesize all four up front -- a one-field 422 retry
    // isn't enough once more than one required field is missing at the same time.
    const name = phoneUsername();
    const create = (extra: Record<string, unknown>) =>
      clerk('/users', { method: 'POST', body: JSON.stringify({
        phone_number: [phone],
        skip_password_requirement: true,
        username: name,
        email_address: [`${name}@phone.zynalive.com`],
        first_name: 'Zynalive',
        last_name: 'User',
        ...extra,
      }) });
    let made = await create({});
    if (made.status === 422) {
      const detail = await made.text();
      if (/username/i.test(detail)) made = await create({ username: phoneUsername() });
      else console.error('clerk create user refused', detail.slice(0, 300));
    }
    if (!made.ok) {
      console.error('clerk create user failed', made.status, (await made.text().catch(() => '')).slice(0, 300));
      throw new ApiError(502, 'auth_provider_error', 'Sign-in is not available right now. Please try again.');
    }
    userId = (await made.json() as { id: string }).id;
    await createProfile(env, userId, {});
    await env.DB.prepare('UPDATE profiles SET phone_number = ? WHERE id = ?').bind(phone, userId).run();
  }

  const tokenRes = await clerk('/sign_in_tokens', { method: 'POST', body: JSON.stringify({ user_id: userId, expires_in_seconds: 60 }) });
  if (!tokenRes.ok) { console.error('clerk sign-in token failed', tokenRes.status, await tokenRes.text()); throw new ApiError(502, 'auth_provider_error', 'Sign-in is not available right now. Please try again.'); }
  const { token } = await tokenRes.json() as { token: string };
  return { ticket: token };
}
