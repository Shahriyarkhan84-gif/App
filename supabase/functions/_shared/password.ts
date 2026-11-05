// Temporary passwords the admin hands to a staff member after a reset (admin-reset-password).
// 16 characters from an alphabet without look-alikes (no 0/O, 1/l/I), always with upper, lower,
// digit and a symbol, from the platform's secure random source.
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGIT = '23456789';
const SYMBOL = '!@#$%*?';
const ALL = UPPER + LOWER + DIGIT + SYMBOL;

/** Uniform random whole number 0..n-1 (n ≤ 256), by rejection sampling. */
function below(n: number): number {
  const limit = 256 - (256 % n);
  const b = new Uint8Array(1);
  for (;;) {
    crypto.getRandomValues(b);
    if (b[0] < limit) return b[0] % n;
  }
}

const pick = (set: string) => set[below(set.length)];

export function temporaryPassword(length = 16): string {
  const chars = [pick(UPPER), pick(LOWER), pick(DIGIT), pick(SYMBOL)];
  while (chars.length < length) chars.push(pick(ALL));
  // Shuffle (Fisher–Yates) so the required kinds aren't always first.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = below(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
