// Countries whose local numbers start with a trunk 0 that is dropped in the international form.
const TRUNK_ZERO = ['92', '91', '880', '234', '44'];

/** Drop a trunk 0 typed after the country code: "+920300…" → "+92300…". */
function dropTrunkZero(e164: string): string {
  for (const cc of TRUNK_ZERO) {
    if (e164.startsWith(`+${cc}0`)) return `+${cc}${e164.slice(cc.length + 2)}`;
  }
  return e164;
}

/**
 * The international form Clerk expects, however the number was typed (fix for Pakistani users,
 * 9 Dec 2026: numbers typed with the country code again, or without the leading 0, were sent to
 * Clerk wrongly and failed). With country "+92", all of these give "+923001234567":
 * "0300 1234567", "300 1234567", "+92 300 1234567", "+92 0300 1234567", "0092 300 1234567",
 * "92 300 1234567".
 */
export function toE164(country: string, number: string) {
  const cc = country.replace(/\D/g, '');
  const typed = number.trim();
  const digits = typed.replace(/\D/g, '');
  if (!digits) return '';
  // Already international: "+…" or "00…".
  if (typed.startsWith('+')) return dropTrunkZero(`+${digits}`);
  if (digits.startsWith('00')) return dropTrunkZero(`+${digits.slice(2)}`);
  // The country code typed again without "+": "92 300 1234567" (long enough to hold a full number).
  if (cc && digits.startsWith(cc) && digits.length - cc.length >= 9 && !digits.startsWith('0')) {
    return dropTrunkZero(`+${digits}`);
  }
  return `+${cc}${digits.replace(/^0+/, '')}`;
}
