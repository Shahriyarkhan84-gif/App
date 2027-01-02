import { ApiError } from './errors';

export const MAX_MESSAGE_BYTES = 300;

/** A chat/DM message body: 1-300 characters, trimmed. Throws on anything else. */
export function messageBody(v: unknown): string {
  if (typeof v !== 'string') throw new ApiError(400, 'invalid_body');
  const s = v.trim();
  if (s.length < 1 || s.length > MAX_MESSAGE_BYTES) throw new ApiError(400, 'invalid_body');
  return s;
}

/** Room ids and user ids as they appear in D1 today: Clerk's `user_...` shape for users, a
 * non-empty token for rooms. Rejects anything that could break a D1 bind or a Durable Object
 * name (no path separators, no empty string). */
export function safeId(v: string, what: 'room_id' | 'user_id'): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(v)) throw new ApiError(400, `invalid_${what}`);
  return v;
}

/** Deterministic, order-independent Durable Object name for a DM thread between two users, so
 * both participants' connections land on the same instance regardless of who opened it. */
export function dmThreadName(a: string, b: string): string {
  if (a === b) throw new ApiError(400, 'not_yourself');
  return [a, b].sort().join(':');
}

/** True if either user has blocked the other -- same invariant as Supabase's `user_blocks`
 * check in ChatPanel/ChatScreen today (`(blocker,blocked)` in either direction refuses). */
export function isBlockedPair(rows: { blocker_id: string; blocked_id: string }[], a: string, b: string): boolean {
  return rows.some((r) => (r.blocker_id === a && r.blocked_id === b) || (r.blocker_id === b && r.blocked_id === a));
}
