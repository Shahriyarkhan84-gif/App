// A server-side gate the consumer sign-in screen (src/app/(auth)/sign-in.tsx) calls right before
// signIn.create({ identifier: email, password }) -- Clerk's own password check happens entirely
// on Clerk's servers, so without this there's nowhere on our side to count a wrong attempt. This
// function checks the password itself (against the same Clerk account(s) signIn.create() would
// use) purely to decide whether to count a failure; the client still calls signIn.create()
// afterwards for the real session (2FA, new-device checks, etc. are all unaffected).
//
// Never counts the staff/Supabase-Auth path: sign-in.tsx tries that first and only reaches here
// once it's already failed for the account (by design, for every normal user), so counting it
// here would lock normal users out after a handful of good logins.
import { handler, HttpError, json, readJson, requireEnv } from '../_shared/cors.ts';
import { fetchTimeout } from '../_shared/http.ts';
import { reserveLoginAttempt, releaseLoginAttempt } from '../_shared/loginLockout.ts';
import { rateLimit } from '../_shared/redis.ts';

const WRONG = new HttpError(401, 'wrong_email_or_password', 'That email or password is not right.');

Deno.serve(
  handler(async (req) => {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    await rateLimit('email-sign-in-ip', `ip:${ip}`, 20, '15 m', { failClosed: true });
    const { email, password } = await readJson<{ email: string; password: string }>(req);
    if (typeof email !== 'string' || typeof password !== 'string' || password.length < 1 || password.length > 200) throw WRONG;
    const normalized = email.trim().toLowerCase();
    if (!normalized || normalized.length > 320) throw WRONG;
    await rateLimit('email-sign-in-email', `email:${normalized}`, 8, '15 m', { failClosed: true });

    const lockoutKey = `email:${normalized}`;
    // Reserved before the lookup: an unknown email must count too, or the 429 itself would reveal
    // which emails have accounts.
    await reserveLoginAttempt(lockoutKey);

    const clerkSecret = requireEnv('CLERK_SECRET_KEY');
    const clerk = (path: string, init?: RequestInit) =>
      fetchTimeout(`https://api.clerk.com/v1${path}`, { ...init, headers: { Authorization: `Bearer ${clerkSecret}`, 'Content-Type': 'application/json' } }, 8_000);

    // A network failure or timeout talking to Clerk is our outage, not a wrong password: release
    // the reserved attempt so it never counts toward the 8-strikes-per-15-min lockout.
    let found: Response;
    try {
      found = await clerk(`/users?email_address=${encodeURIComponent(normalized)}&limit=10`);
    } catch (e) {
      await releaseLoginAttempt(lockoutKey);
      console.error('Clerk user lookup failed', e instanceof Error ? e.message : String(e));
      throw new HttpError(502, 'auth_provider_error', 'Sign-in is not available right now. Please try again.');
    }
    if (!found.ok) {
      await releaseLoginAttempt(lockoutKey);
      throw new HttpError(502, 'auth_provider_error', 'Sign-in is not available right now. Please try again.');
    }
    const users = (await found.json()) as { id: string }[];

    // Several Clerk accounts can share one email (stray/duplicate signups); any one of them
    // matching the password is enough -- signIn.create() will resolve the same ambiguity itself.
    let verified = false;
    let providerError = false;
    for (const u of users) {
      let check: Response;
      try {
        check = await clerk(`/users/${encodeURIComponent(u.id)}/verify_password`, { method: 'POST', body: JSON.stringify({ password }) });
      } catch (e) {
        providerError = true;
        console.error('Clerk verify_password failed', e instanceof Error ? e.message : String(e));
        continue;
      }
      if (check.status >= 500) { providerError = true; continue; }
      if (check.ok && ((await check.json().catch(() => ({}))) as { verified?: boolean }).verified === true) { verified = true; break; }
    }

    if (verified) {
      await releaseLoginAttempt(lockoutKey);
      return json({ ok: true });
    }
    if (providerError && users.length <= 1) {
      // Nothing we could actually check -- don't charge the user for our own provider's outage.
      await releaseLoginAttempt(lockoutKey);
      throw new HttpError(502, 'auth_provider_error', 'Sign-in is not available right now. Please try again.');
    }
    throw WRONG;
  }),
);
