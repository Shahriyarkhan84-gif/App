// Pure helpers for phone sign-in with Didit codes (phone-otp Edge Function). Kept free of network
// calls so they can be unit-tested.

/** A plausible E.164 number: "+" then 8 to 15 digits, not starting with 0. */
export function isE164(phone: unknown): phone is string {
  return typeof phone === 'string' && /^\+[1-9]\d{7,14}$/.test(phone);
}

export type CheckOutcome = 'approved' | 'wrong_code' | 'code_expired' | 'code_declined';

/**
 * Reads Didit's POST /v3/phone/check/ answer. Only "Approved" for the same number signs anyone in:
 * "Failed" is a wrong code with tries left, "Declined" is final (too many tries or a risky number),
 * "Expired or Not Found" means there is no live code. A different number in the report is refused.
 */
export function checkOutcome(data: unknown, phone: string): CheckOutcome {
  const d = (data ?? {}) as { status?: string; phone?: { full_number?: string } | null };
  if (d.status === 'Approved') return d.phone?.full_number === phone ? 'approved' : 'code_expired';
  if (d.status === 'Failed') return 'wrong_code';
  if (d.status === 'Declined') return 'code_declined';
  return 'code_expired';
}

/** A random, valid username for a new phone account when the Clerk instance requires one. */
export function phoneUsername(rand: () => number = Math.random): string {
  let s = 'zl';
  for (let i = 0; i < 9; i++) s += Math.floor(rand() * 10);
  return s;
}
