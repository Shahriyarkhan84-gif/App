/**
 * X · Y · Z mini game (free, points only). The server deals and decides; these helpers only turn
 * what `xyz_state()` returns into what the panel shows. Docs: docs/ECONOMY.md "X · Y · Z game".
 */
export type Seat = 'X' | 'Y' | 'Z';
export const SEATS: readonly Seat[] = ['X', 'Y', 'Z'];

export type XyzState = {
  now: string;
  round_no: number;
  starts_at: string;
  picks_close_at: string;
  ends_at: string;
  phase: 'pick' | 'result';
  counts: Record<Seat, number>;
  my_pick: Seat | null;
  me: { points: number; streak: number; best_streak: number; played: number; won: number; rank: number | null };
  cards: number[] | null; // 9 cards once picks close: X = 0..2, Y = 3..5, Z = 6..8
  hands: string[] | null;
  winner: Seat | null;
  history: { round_no: number; winner: Seat; hand: string }[];
};

/** Time between two cards turning over during the reveal. */
export const REVEAL_STEP_MS = 500;

const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const SUITS = ['♠', '♥', '♣', '♦'];

/** Card number from the server (rank-2)*4 + suit → "K", "♠", red? */
export function cardFace(card: number) {
  const suit = card % 4;
  return { rank: RANKS[Math.floor(card / 4)] ?? '?', suit: SUITS[suit], red: suit === 1 || suit === 3 };
}

/** Whole seconds left until `iso`, given the current (server-corrected) time. */
export function secondsUntil(iso: string, nowMs: number) {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - nowMs) / 1000));
}

/** How many of the 9 cards have turned over: one every REVEAL_STEP_MS after picks close, X first. */
export function revealedCount(picksCloseAt: string, nowMs: number) {
  const since = nowMs - new Date(picksCloseAt).getTime();
  if (since < 0) return 0;
  return Math.min(9, Math.floor(since / REVEAL_STEP_MS) + 1);
}

/** Share of picks per seat, whole percentages (0 when nobody has picked yet). */
export function pickShares(counts: Record<Seat, number>): Record<Seat, number> {
  const total = counts.X + counts.Y + counts.Z;
  if (!total) return { X: 0, Y: 0, Z: 0 };
  return { X: Math.round((counts.X / total) * 100), Y: Math.round((counts.Y / total) * 100), Z: Math.round((counts.Z / total) * 100) };
}

/** First letter of a hand for the history board: H, P, S, T. */
export function handLetter(hand: string) {
  return hand === 'High card' ? 'H' : hand.slice(0, 1).toUpperCase();
}

export const XYZ_RULES =
  'Pick X, Y or Z in 30 seconds. Each gets 3 cards, which turn over one by one.\n\n' +
  'Best hand wins:\n1. Trail: three of the same rank\n2. Sequence: three in a row (A-K-Q highest, A-2-3 lowest)\n3. Pair\n4. High card\n\n' +
  'Right pick: +10 points, +2 more for every win in a row (up to +30). It is free: points are just for fun and the ranking, they can\'t be bought or cashed out.';
