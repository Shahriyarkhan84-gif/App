/** "+92" and "0300 1234567" → "+923001234567": the international form Clerk expects (a local number's leading 0 is dropped). */
export function toE164(country: string, number: string) {
  const cc = `+${country.replace(/\D/g, '')}`;
  const digits = number.replace(/\D/g, '').replace(/^0+/, '');
  return digits ? `${cc}${digits}` : '';
}
