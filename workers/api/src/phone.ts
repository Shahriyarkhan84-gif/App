import { ApiError } from './errors';

/** E.164: + then 8 to 15 digits, first digit 1-9. Throws invalid_phone otherwise. */
export function isE164(phone: unknown): string {
  if (typeof phone !== 'string' || !/^\+[1-9]\d{7,14}$/.test(phone)) throw new ApiError(400, 'invalid_phone', 'Please enter a valid phone number.');
  return phone;
}

/** A random, changeable placeholder username for a brand-new phone account (same shape as the
 * existing Supabase phone-otp flow's `phoneUsername()`). */
export function phoneUsername(): string {
  return 'user_' + crypto.randomUUID().replace(/-/g, '').slice(0, 10);
}
