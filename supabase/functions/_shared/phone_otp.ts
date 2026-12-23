// Pure helpers for phone sign-in with Vonage Verify codes (phone-otp Edge Function). Kept free of
// network calls so they can be unit-tested.

/** A plausible E.164 number: "+" then 8 to 15 digits, not starting with 0. */
export function isE164(phone: unknown): phone is string {
  return typeof phone === 'string' && /^\+[1-9]\d{7,14}$/.test(phone);
}

/** Vonage's classic Verify API wants the number without the leading "+". */
export function vonageNumber(phone: string): string {
  return phone.slice(1);
}

export type CheckOutcome = 'approved' | 'wrong_code' | 'too_many_tries' | 'code_expired';

/**
 * Reads Vonage's POST /verify/check/json answer. "0" is the only success; "16" is a wrong code
 * (tries remain), "17" is too many wrong tries (final), anything else (expired, no such request,
 * already verified, network error) is treated as "start over" rather than signing anyone in.
 */
export function checkOutcome(data: unknown): CheckOutcome {
  const status = (data as { status?: string } | null)?.status;
  if (status === '0') return 'approved';
  if (status === '16') return 'wrong_code';
  if (status === '17') return 'too_many_tries';
  return 'code_expired';
}

/**
 * Reads Vonage's POST /verify/json answer. "0" means a code is on its way; "10" means a request
 * for this number is already in flight (the existing request_id is reused); anything else is a
 * send failure (bad number, concurrent-verifications limit, blocked, etc).
 */
export function sendOutcome(data: unknown): 'sent' | 'in_progress' | 'failed' {
  const status = (data as { status?: string } | null)?.status;
  if (status === '0') return 'sent';
  if (status === '10') return 'in_progress';
  return 'failed';
}

/** A random, valid username for a new phone account when the Clerk instance requires one. */
export function phoneUsername(rand: () => number = Math.random): string {
  let s = 'zl';
  for (let i = 0; i < 9; i++) s += Math.floor(rand() * 10);
  return s;
}

// Unlike Didit's check response, Vonage's POST /verify/check/json never echoes back which phone
// number a request_id belongs to — it only confirms the code was right for that request_id. Without
// binding the two ourselves, verify with a correct code for request A plus someone else's `phone`
// would hand out a sign-in ticket for that other number. So `send` wraps Vonage's request_id in a
// token signed over (request_id, phone, expiry); `verify` only accepts a token whose signature
// recomputes for the phone actually submitted.
async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  let bin = '';
  for (const b of new Uint8Array(sig)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const VONAGE_REQUEST_ID = /^[0-9a-f]{32}$/i;

export async function signRequestToken(requestId: string, phone: string, secret: string, ttlSeconds = 600): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = await hmac(secret, `${requestId}.${phone}.${exp}`);
  return `${requestId}.${exp}.${sig}`;
}

/** Returns the inner Vonage request_id only if the token is well-formed, unexpired, and was signed
 * for this exact phone number; otherwise null (treated the same as an expired/unknown code). */
export async function verifyRequestToken(token: string, phone: string, secret: string): Promise<string | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [requestId, expStr, sig] = parts;
  if (!VONAGE_REQUEST_ID.test(requestId)) return null;
  const exp = Number(expStr);
  if (!Number.isInteger(exp) || exp < Math.floor(Date.now() / 1000)) return null;
  const expected = await hmac(secret, `${requestId}.${phone}.${exp}`);
  if (expected.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0 ? requestId : null;
}
