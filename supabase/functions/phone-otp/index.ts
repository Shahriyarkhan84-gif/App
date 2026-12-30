// Phone sign-in with codes sent by Vonage Verify (owner, 22 Dec 2026: full replacement of Clerk's
// own SMS, "use Vonage for phone OTP"; 23 Dec 2026: switched from raw fetch() calls to the official
// @vonage/server-sdk, which wraps the same classic Verify v1 API with typed methods).
// Signed-out callers:
//   { action: 'send',   phone }                      → vonage.verify.start(...)
//   { action: 'verify', phone, code, request_id }     → vonage.verify.check(...);
//     only status "0" (approved) continues. The Clerk account with that phone number is found, or
//     created when the number is new, and a one-minute Clerk sign-in ticket is returned; the app
//     redeems it with signIn.create({ strategy: 'ticket' }), same as ID login.
// Never says whether a number has an account. Staff accounts, restricted accounts and accounts with
// two-step verification are refused (a ticket would skip their second step), as in id-sign-in.
// Rate-limited per caller and per number; Vonage also caps tries per code and concurrent requests
// per number.
import { Vonage } from 'npm:@vonage/server-sdk@3.32.0';

import { handler, HttpError, json, readJson, requireEnv } from '../_shared/cors.ts';
import { fetchTimeout } from '../_shared/http.ts';
import { checkOutcome, isE164, phoneUsername, sendOutcome, signRequestToken, verifyRequestToken, vonageNumber } from '../_shared/phone_otp.ts';
import { rateLimit } from '../_shared/redis.ts';
import { adminClient } from '../_shared/supabase.ts';

const UNAVAILABLE = new HttpError(502, 'phone_unavailable', 'Phone codes are not available right now.');
// Signs the request_id → phone binding (see phone_otp.ts). Reusing the service-role key as HMAC key
// material needs no new secret and is never exposed to the client; it's long, random, and already
// server-only.
const tokenSecret = () => requireEnv('SUPABASE_SERVICE_ROLE_KEY');

// Built once per isolate, not per request — apiKey/apiSecret never change within a deployment.
let vonageClient: Vonage | undefined;
function vonage(): Vonage {
  if (!vonageClient) {
    vonageClient = new Vonage({ apiKey: requireEnv('VONAGE_API_KEY'), apiSecret: requireEnv('VONAGE_API_SECRET') });
  }
  return vonageClient;
}

Deno.serve(
  handler(async (req) => {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    await rateLimit('phone-otp-ip', `ip:${ip}`, 30, '15 m', { failClosed: true });
    const { action, phone, code, request_id } = await readJson<{ action: string; phone: string; code: string; request_id: string }>(req);
    if (!isE164(phone)) throw new HttpError(400, 'invalid_phone', 'Please enter a valid phone number.');

    if (action === 'send') {
      await rateLimit('phone-otp-send', `phone:${phone}`, 5, '1 h', { failClosed: true });
      const sent = await vonage().verify
        .start({ number: vonageNumber(phone), brand: 'Zynalive', codeLength: 6 })
        .catch((e) => {
          console.error('Vonage verify.start threw', e instanceof Error ? e.message : String(e));
          throw UNAVAILABLE;
        });
      const outcome = sendOutcome(sent);
      if (outcome === 'failed') {
        const status = sent.status as string | undefined;
        if (status === '15') throw new HttpError(403, 'phone_blocked', 'We can’t send a code to this number.');
        if (status === '3' || status === '6') throw new HttpError(400, 'invalid_phone', 'Phone codes are not available for this country.');
        if (status === '29') throw new HttpError(429, 'rate_limited', 'Too many codes. Please wait a few minutes.');
        throw UNAVAILABLE;
      }
      if (typeof sent.requestId !== 'string') throw UNAVAILABLE;
      // Bind this request_id to this phone now, since Vonage's check call won't echo it back later.
      const token = await signRequestToken(sent.requestId, phone, tokenSecret());
      return json({ ok: true, request_id: token });
    }

    if (action !== 'verify') throw new HttpError(400, 'invalid_action', 'Unknown action');
    await rateLimit('phone-otp-verify', `phone:${phone}`, 10, '15 m', { failClosed: true });
    if (typeof code !== 'string' || !/^\d{4,10}$/.test(code)) throw new HttpError(400, 'wrong_code', 'That code is not right.');
    if (typeof request_id !== 'string') throw new HttpError(400, 'code_expired', 'Please request a new code.');
    const vonageRequestId = await verifyRequestToken(request_id, phone, tokenSecret());
    if (!vonageRequestId) throw new HttpError(400, 'code_expired', 'Please request a new code.');
    const checked = await vonage().verify.check(vonageRequestId, code).catch((e) => {
      console.error('Vonage verify.check threw', e instanceof Error ? e.message : String(e));
      throw UNAVAILABLE;
    });
    const outcome = checkOutcome(checked);
    if (outcome !== 'approved') throw new HttpError(400, outcome, outcome);

    // The number is proven. Find its Clerk account, or create one for a new number.
    const clerkSecret = requireEnv('CLERK_SECRET_KEY');
    const clerk = (path: string, init?: RequestInit) =>
      fetchTimeout(`https://api.clerk.com/v1${path}`, { ...init, headers: { Authorization: `Bearer ${clerkSecret}`, 'Content-Type': 'application/json' } }, 8_000);
    const found = await clerk(`/users?phone_number=${encodeURIComponent(phone)}&limit=2`);
    if (!found.ok) throw new HttpError(502, 'auth_provider_error', 'Sign-in is not available right now. Please try again.');
    const users = (await found.json()) as { id: string; two_factor_enabled?: boolean }[];
    let userId = users[0]?.id ?? null;

    if (userId) {
      if (users[0].two_factor_enabled) throw new HttpError(403, 'use_email_sign_in', 'This account uses two-step verification. Please sign in with email and password.');
      const { data, error } = await adminClient().rpc('internal_user_sign_in_check', { p_user: userId });
      if (error) throw new HttpError(500, 'internal', 'Something went wrong');
      const reason = (data as { reason?: string } | null)?.reason;
      if (reason === 'staff') throw new HttpError(403, 'use_staff_sign_in', 'Staff accounts sign in with email, password and their two-step code.');
      if (reason === 'restricted') throw new HttpError(403, 'account_restricted', 'This account is restricted. Please contact support.');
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
        // The instance requires a username: give the new account a random one (changeable in the app).
        if (/username/i.test(detail)) made = await create({ username: phoneUsername() });
        else console.error('clerk create user refused', detail.slice(0, 300));
      }
      if (!made.ok) {
        console.error('clerk create user failed', made.status, (await made.text().catch(() => '')).slice(0, 300));
        throw new HttpError(502, 'auth_provider_error', 'Sign-in is not available right now. Please try again.');
      }
      userId = ((await made.json()) as { id: string }).id;
    }

    const tokenRes = await clerk('/sign_in_tokens', { method: 'POST', body: JSON.stringify({ user_id: userId, expires_in_seconds: 60 }) });
    if (!tokenRes.ok) {
      console.error('clerk sign-in token failed', tokenRes.status, await tokenRes.text());
      throw new HttpError(502, 'auth_provider_error', 'Sign-in is not available right now. Please try again.');
    }
    const { token } = (await tokenRes.json()) as { token: string };
    return json({ ticket: token });
  }),
);
