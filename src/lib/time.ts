/** Short relative time for lists: "now", "5m", "3h", "Yesterday", then "12 Sep". */
export function shortTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const mins = Math.round((now.getTime() - d.getTime()) / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)}h`;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/**
 * Shape for the "Updated Xm ago" stale-data caption (StateView's `StaleBadge`): reuses
 * `shortTime` instead of a second formatter, and splits its output into the pieces the
 * translated `state.stale.*` phrasings need (a bare number/unit never reads naturally translated
 * on its own in every language, so the caller picks the matching catalog key).
 */
export type AgoParts = { kind: 'now' } | { kind: 'ago'; time: string } | { kind: 'yesterday' } | { kind: 'date'; date: string };
export function agoParts(at: number, now: Date = new Date()): AgoParts {
  const word = shortTime(new Date(at).toISOString(), now);
  if (word === 'now') return { kind: 'now' };
  if (word === 'Yesterday') return { kind: 'yesterday' };
  if (/^\d+[mh]$/.test(word)) return { kind: 'ago', time: word };
  return { kind: 'date', date: word };
}
