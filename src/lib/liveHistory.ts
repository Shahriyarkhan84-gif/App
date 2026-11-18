/** Helpers for Creator Center's live numbers (dashboard and Live history). */
export type StreamTimes = { started_at: string; ended_at: string | null; paused_seconds?: number | null };

/** How long a live ran, in seconds, without its paused time (a live still running counts up to `now`). */
export function streamSeconds(s: StreamTimes, now: number = Date.now()): number {
  return Math.max(0, ((s.ended_at ? new Date(s.ended_at).getTime() : now) - new Date(s.started_at).getTime()) / 1000 - (s.paused_seconds ?? 0));
}

/** "1h 42m" / "58m". */
export function duration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (m === 60) return `${h + 1}h 0m`;
  return h ? `${h}h ${m}m` : `${m}m`;
}

export type Period = 'week' | 'lastWeek' | 'month';

/** Start (inclusive) and end (exclusive) of a period in local time; weeks start on Monday. */
export function periodRange(period: Period, now: Date = new Date()): { from: Date; to: Date } {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monday = new Date(day); monday.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  if (period === 'month') return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: new Date(now.getFullYear(), now.getMonth() + 1, 1) };
  if (period === 'lastWeek') { const from = new Date(monday); from.setDate(monday.getDate() - 7); return { from, to: monday }; }
  const to = new Date(monday); to.setDate(monday.getDate() + 7);
  return { from: monday, to };
}
