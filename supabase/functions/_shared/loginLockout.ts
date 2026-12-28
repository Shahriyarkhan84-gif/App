// 5 failed attempts then blocked until the next midnight Pakistan time (owner diagram, 28 Dec
// 2026) -- a fixed daily reset, not a rolling window (see the migration this calls:
// private.login_attempt_reserve/release, 20261228140000_login_attempt_lockout.sql). Separate
// keys per sign-in surface (id/email/phone) so a lockout on one never blocks another.
import { HttpError } from './cors.ts';
import { adminClient } from './supabase.ts';

export const BLOCKED_UNTIL_MIDNIGHT_PKT = new HttpError(
  429,
  'blocked_until_midnight_pkt',
  'Too many login attempts. Please try again after 12:00 AM Pakistan time.',
);

/** Counts one attempt against `key`; throws BLOCKED_UNTIL_MIDNIGHT_PKT once 5 are on the books.
 * The RPC itself never raises (see the migration) -- it returns whether this call is blocked,
 * and this is what turns that into the thrown error. */
export async function reserveLoginAttempt(key: string): Promise<void> {
  const { data, error } = await adminClient().rpc('login_attempt_reserve', { p_key: key });
  if (error) {
    console.error('login_attempt_reserve failed', error.message);
    return;
  }
  const row = (Array.isArray(data) ? data[0] : data) as { tries?: number; blocked?: boolean } | null;
  if (row?.blocked) throw BLOCKED_UNTIL_MIDNIGHT_PKT;
}

/** Call once an attempt turns out not to have been a wrong password/code (it succeeded, or
 * failed for a reason unrelated to the credential -- restricted account, 2FA, a provider 5xx). */
export async function releaseLoginAttempt(key: string): Promise<void> {
  const { error } = await adminClient().rpc('login_attempt_release', { p_key: key });
  if (error) console.error('login_attempt_release failed', error.message);
}
