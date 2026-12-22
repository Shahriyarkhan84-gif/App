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
