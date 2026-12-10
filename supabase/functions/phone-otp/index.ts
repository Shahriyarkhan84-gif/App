// Phone sign-in with codes sent by Didit (owner, 9 Dec 2026: "use Didit for phone OTP").
// Signed-out callers:
//   { action: 'send',   phone, channel? }               → Didit sends a code (POST /v3/phone/send/):
//     WhatsApp first, SMS if WhatsApp can't deliver; channel 'sms' = SMS only (owner, 10 Dec 2026)
//   { action: 'verify', phone, code, verification_id? } → Didit checks it (POST /v3/phone/check/);
//     only "Approved" for the same number continues. The Clerk account with that phone number is
//     found, or created when the number is new, and a one-minute Clerk sign-in ticket is returned;
//     the app redeems it with signIn.create({ strategy: 'ticket' }) as ID login does.
// Never says whether a number has an account. Staff accounts, restricted accounts and accounts with
// two-step verification are refused (a ticket would skip their second step), as in id-sign-in.
// Rate-limited per caller and per number; Didit also caps tries per code and per number.
import { handler, HttpError, json, readJson, requireEnv } from '../_shared/cors.ts';
import { type Channel, checkOutcome, isE164, phoneUsername, sendPlan, sendResult } from '../_shared/phone_otp.ts';
import { rateLimit } from '../_shared/redis.ts';
import { adminClient } from '../_shared/supabase.ts';

const UNAVAILABLE = new HttpError(502, 'phone_unavailable', 'Phone codes are not available right now.');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function didit(path: string, body: unknown) {
  const res = await fetch(`https://verification.didit.me/v3${path}`, {
    method: 'POST',
    headers: { 'x-api-key': requireEnv('DIDIT_API_KEY'), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 429) throw new HttpError(429, 'rate_limited', 'Too many codes. Please wait a few minutes.');
  if (res.status === 400 && path === '/phone/send/') {
    throw new HttpError(400, 'invalid_phone', data.code === 'phone_destination_unsupported'
      ? 'Phone codes are not available for this country.' : 'This number cannot receive codes. Please check it.');
  }
  if (res.status !== 200) {
    console.error('Didit phone API error', path, res.status, JSON.stringify(data).slice(0, 300));
    throw UNAVAILABLE;
  }
  return data;
}

Deno.serve(
  handler(async (req) => {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    await rateLimit('phone-otp-ip', `ip:${ip}`, 30, '15 m', { failClosed: true });
    const { action, phone, code, verification_id, channel } = await readJson<{ action: string; phone: string; code: string; verification_id: string; channel: string }>(req);
    if (!isE164(phone)) throw new HttpError(400, 'invalid_phone', 'Please enter a valid phone number.');

    if (action === 'send') {
      await rateLimit('phone-otp-send', `phone:${phone}`, 5, '1 h', { failClosed: true });
      const plan = sendPlan(channel);
      let last: Record<string, unknown> | null = null;
      let used: Channel | null = null;
      for (const ch of plan) {
        try {
          last = await didit('/phone/send/', { phone_number: phone, options: ch === 'sms' ? { preferred_channel: 'sms', sms_sender_name: 'Zynalive' } : { preferred_channel: 'whatsapp' } });
        } catch (e) {
          // Only a channel that couldn't deliver moves on; a bad number or too many codes stop here.
          if (e === UNAVAILABLE && ch !== plan.at(-1)) continue;
          throw e;
        }
        const result = sendResult(last);
        if (result === 'blocked') throw new HttpError(403, 'phone_blocked', 'We can’t send a code to this number.');
        used = ch;
        if (result === 'sent' || ch === plan.at(-1)) break;
      }
      return json({ ok: true, channel: used, verification_id: typeof last?.verification_id === 'string' ? last.verification_id : null });
    }

    if (action !== 'verify') throw new HttpError(400, 'invalid_action', 'Unknown action');
    await rateLimit('phone-otp-verify', `phone:${phone}`, 10, '15 m', { failClosed: true });
    if (typeof code !== 'string' || !/^[A-Za-z0-9]{4,10}$/.test(code)) throw new HttpError(400, 'wrong_code', 'That code is not right.');
    const checked = await didit('/phone/check/', {
      phone_number: phone, code, ...(typeof verification_id === 'string' && UUID.test(verification_id) ? { verification_id } : {}),
    });
    const outcome = checkOutcome(checked, phone);
    if (outcome !== 'approved') throw new HttpError(400, outcome, outcome);

    // The number is proven. Find its Clerk account, or create one for a new number.
    const clerkSecret = requireEnv('CLERK_SECRET_KEY');
    const clerk = (path: string, init?: RequestInit) =>
      fetch(`https://api.clerk.com/v1${path}`, { ...init, headers: { Authorization: `Bearer ${clerkSecret}`, 'Content-Type': 'application/json' } });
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
      const create = (extra: Record<string, unknown>) =>
        clerk('/users', { method: 'POST', body: JSON.stringify({ phone_number: [phone], skip_password_requirement: true, ...extra }) });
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
