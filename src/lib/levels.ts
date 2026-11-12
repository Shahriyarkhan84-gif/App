/** Wealth and host levels (server: `my_levels`, curve in platform_settings.levels). Display only. */
export type Level = { level: number; amount: number; current: number; next: number | null; max: number };
export type MyLevels = { wealth: Level; host: Level };

/** How far through the current level (0–1), and how much is left to the next one (null at the top). */
export function levelProgress(l: Level): { pct: number; toGo: number | null } {
  if (l.next == null) return { pct: 1, toGo: null };
  const span = Math.max(1, l.next - l.current);
  return { pct: Math.min(1, Math.max(0, (l.amount - l.current) / span)), toGo: Math.max(0, l.next - l.amount) };
}
