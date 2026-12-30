// Sign in with Zynalive ID + password (owner, 21 Nov 2026; Figma "ID login" → I1).
// Signed-out callers send { id, password }. The ID number is looked up in the database
// (internal_id_sign_in_lookup: service role only). A Supabase-Auth staff account (owner, 17 Dec 2026;
// currently just the staff pilot) has its password checked against Supabase Auth and gets back a
// Supabase session instead of a Clerk ticket -- it has no Clerk identity to check against. Everyone
// else keeps the original flow: Clerk checks the password, then a one-minute Clerk sign-in ticket is
// returned; the app redeems it with signIn.create({ strategy: 'ticket' }).
// Never says whether an ID exists: unknown IDs and wrong passwords get the same answer. Plain Clerk
// staff accounts and accounts with two-step verification are told to use their usual sign-in, because
// a ticket would skip the second step. Rate-limited per caller and per ID so passwords can't be guessed.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { handler, HttpError, json, readJson, requireEnv } from '../_shared/cors.ts';
import { trackAuthEvent } from '../_shared/didit.ts';
import { fetchTimeout } from '../_shared/http.ts';
import { releaseLoginAttempt, reserveLoginAttempt } from '../_shared/loginLockout.ts';
import { rateLimit } from '../_shared/redis.ts';
import { adminClient } from '../_shared/supabase.ts';

const WRONG = new HttpError(401, 'wrong_id_or_password', 'That ID or password is not right.');

Deno.serve(
  handler(async (req) => {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    await rateLimit('id-sign-in-ip', `ip:${ip}`, 20, '15 m', { failClosed: true });
    const { id, password } = await readJson<{ id: string; password: string }>(req);
    const digits = typeof id === 'string' ? id.replace(/\D/g, '') : '';
    if (!/^\d{4,15}$/.test(digits) || typeof password !== 'string' || password.length < 1 || password.length > 200) throw WRONG;
    await rateLimit('id-sign-in-id', `id:${digits}`, 8, '15 m', { failClosed: true });
    // Reserved before the lookup: an unknown ID must count too, or the 429 would itself reveal
    // which IDs exist (undoing the account-enumeration fix). Released below once an attempt turns
    // out not to have been a wrong password after all.
    const lockoutKey = `id:${digits}`;
    await reserveLoginAttempt(lockoutKey);

    const { data, error } = await adminClient().rpc('internal_id_sign_in_lookup', { p_number: Number(digits) });
    if (error) throw new HttpError(500, 'internal', 'Something went wrong');
    const found = data as { ok: boolean; reason?: string; user_id?: string; auth_user_id?: string | null };
    const userId = found.user_id ?? null;
    if (!userId) throw WRONG;

    // Supabase-Auth staff account: check the password against Supabase Auth, not Clerk.
    if (found.auth_user_id) {
      const { data: authUser, error: authUserError } = await adminClient().auth.admin.getUserById(found.auth_user_id);
      if (authUserError || !authUser.user?.email) throw new HttpError(500, 'internal', 'Something went wrong');
      const anon = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_ANON_KEY'), { auth: { persistSession: false } });
      const { data: session, error: signInError } = await anon.auth.signInWithPassword({ email: authUser.user.email, password });
      if (signInError || !session.session) throw WRONG;
      await releaseLoginAttempt(lockoutKey);
      // Only someone with the right password learns why else they can't use ID sign-in.
      if (found.reason === 'staff') throw new HttpError(403, 'use_staff_sign_in', 'Staff accounts sign in with email, password and their two-step code.');
      if (found.reason === 'restricted') throw new HttpError(403, 'account_restricted', 'This account is restricted. Please contact support.');
      try {
        await adminClient().rpc('internal_record_staff_login', { p_user: userId, p_ip: ip, p_user_agent: req.headers.get('user-agent') });
      } catch (e) {
        console.error('internal_record_staff_login failed', e);
      }
      return json({ supabaseSession: { access_token: session.session.access_token, refresh_token: session.session.refresh_token } });
    }

    const clerkSecret = requireEnv('CLERK_SECRET_KEY');
    const clerk = (path: string, init?: RequestInit) =>
      fetchTimeout(`https://api.clerk.com/v1${path}`, { ...init, headers: { Authorization: `Bearer ${clerkSecret}`, 'Content-Type': 'application/json' } }, 8_000);

    // Clerk checks the password (a user without one, e.g. Google-only, simply fails here).
    const check = await clerk(`/users/${encodeURIComponent(userId)}/verify_password`, { method: 'POST', body: JSON.stringify({ password }) });
    if (check.status >= 500) {
      await releaseLoginAttempt(lockoutKey);
      throw new HttpError(502, 'auth_provider_error', 'Sign-in is not available right now. Please try again.');
    }
    const verified = check.ok && ((await check.json().catch(() => ({}))) as { verified?: boolean }).verified === true;
    if (!verified) {
      await trackAuthEvent({ eventId: crypto.randomUUID(), action: 'login_failed', vendorData: userId, ip });
      throw WRONG;
    }
    await releaseLoginAttempt(lockoutKey);
    // Only someone with the right password learns why else they can't use ID sign-in.
    if (found.reason === 'staff') throw new HttpError(403, 'use_staff_sign_in', 'Staff accounts sign in with email, password and their two-step code.');
    if (found.reason === 'restricted') throw new HttpError(403, 'account_restricted', 'This account is restricted. Please contact support.');
    const user = await clerk(`/users/${encodeURIComponent(userId)}`);
    if (!user.ok) throw new HttpError(502, 'auth_provider_error', 'Sign-in is not available right now. Please try again.');
    if ((await user.json() as { two_factor_enabled?: boolean }).two_factor_enabled) {
      throw new HttpError(403, 'use_email_sign_in', 'This account uses two-step verification. Please sign in with email and password.');
    }

    const tokenRes = await clerk('/sign_in_tokens', { method: 'POST', body: JSON.stringify({ user_id: userId, expires_in_seconds: 60 }) });
    if (!tokenRes.ok) {
      console.error('clerk sign-in token failed', tokenRes.status, await tokenRes.text());
      throw new HttpError(502, 'auth_provider_error', 'Sign-in is not available right now. Please try again.');
    }
    const { token } = (await tokenRes.json()) as { token: string };
    await trackAuthEvent({ eventId: crypto.randomUUID(), action: 'login', vendorData: userId, ip });
    return json({ ticket: token });
  }),
);

