import { Platform } from 'react-native';

/**
 * X · Y · Z mini game. The server deals and decides; these helpers only turn what `xyz_state()`
 * returns into what the panel shows. Docs: docs/ECONOMY.md "X · Y · Z game".
 *
 * Currency (owner, 23 Dec 2026, after docs/APPLE_POLICY.md and docs/GOOGLE_POLICY.md flagged real
 * money staked on a chance game as an App Store 5.3.3/5.3.4 and Google Play real-money-gaming
 * violation): real Zynalive diamonds on the web build only; free, non-withdrawable game points on
 * the native app, so the iOS/Android binaries submitted to Apple/Google never stake real money.
 */
export const XYZ_CURRENCY: 'points' | 'diamonds' = Platform.OS === 'web' ? 'diamonds' : 'points';
export const XYZ_LABEL = XYZ_CURRENCY === 'diamonds' ? 'Diamonds' : 'Points';

export type Seat = 'X' | 'Y' | 'Z';
export const SEATS: readonly Seat[] = ['X', 'Y', 'Z'];

export type XyzState = {
  now: string;
  round_no: number;
  starts_at: string;
  picks_close_at: string;
  ends_at: string;
  phase: 'pick' | 'result';
  totals: Record<Seat, number>; // diamonds people put on each seat (the AI's pick isn't counted)
  my_bet: { seat: Seat; amount: number } | null;
  ai_seat: Seat; // Zyna AI's pick this round
  /** Your wallet diamonds (older servers send only `points`). */
  diamonds?: number;
  points: number;
  last: { round_no: number; seat: Seat; amount: number; payout: number } | null;
  cards: number[] | null; // 9 cards once bets close: X = 0..2, Y = 3..5, Z = 6..8
  hands: string[] | null;
  winner: Seat | null;
  /** Last 20 finished rounds, oldest first, each with your own bet (null if you didn't play it). */
  history: { round_no: number; winner: Seat; hand: string; ends_at?: string; my_seat?: Seat | null; my_amount?: number | null; my_payout?: number | null }[];
};

/** Chip values (diamonds). */
export const CHIPS = [100, 1000, 10000, 100000] as const;
export const MAX_BET = 100000;
export const PAYOUT = 2.9;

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

/** 1,000 → "1K", 100,000 → "100K", 312,400 → "312K". */
export function shortPoints(n: number) {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${Math.floor(n / 1000)}K`;
  return String(n);
}

/** First letter of a hand for the history board: H, P, S, T. */
export function handLetter(hand: string) {
  return hand === 'High card' ? 'H' : hand.slice(0, 1).toUpperCase();
}

export const XYZ_RULES =
  'Pick a chip, then tap X, Y or Z within 30 seconds (one seat a round, up to 100,000). Each seat gets 3 cards, which turn over one by one.\n\n' +
  'Best hand wins:\n1. Trail: three of the same rank\n2. Sequence: three in a row (A-K-Q highest, A-2-3 lowest)\n3. Pair\n4. High card\n\n' +
  `A right pick pays 2.9x in ${XYZ_LABEL.toLowerCase()}.\n\n` +
  (XYZ_CURRENCY === 'diamonds'
    ? 'You play with your real Zynalive diamonds: a bet leaves your wallet and a win comes back to it. Every bet and win shows in your wallet history. 18+ only.'
    : "You play with free game points — they can't be bought, gifted, withdrawn or swapped for anything. Everyone starts with 50,000 and tops back up to 50,000 once a day. 18+ only.");
