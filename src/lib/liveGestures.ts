/** Viewer live room (Clean view): a short tap toggles the controls, a firm upward swipe opens the next live. */
export type Gesture = 'tap' | 'swipe_up' | 'none';

export function classifyGesture(dx: number, dy: number, ms: number): Gesture {
  if (dy < -80 && Math.abs(dy) > Math.abs(dx) * 1.5) return 'swipe_up';
  if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && ms < 400) return 'tap';
  return 'none';
}

/** The next live to open: the most-watched one this viewer hasn't seen in this run of swipes. */
export function pickNextRoom(candidates: { id: string }[], currentId: string, seen: readonly string[]): string | null {
  const skip = new Set([currentId, ...seen]);
  return candidates.find((r) => !skip.has(r.id))?.id ?? candidates.find((r) => r.id !== currentId)?.id ?? null;
}
