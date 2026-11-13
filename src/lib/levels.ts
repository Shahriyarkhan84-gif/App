/** Wealth and host levels (server: `my_levels`, curve in platform_settings.levels). Display only. */
/** `targets[i]` is what Lv i+1 needs (targets[0] = 0). */
export type Level = { level: number; amount: number; current: number; next: number | null; max: number; targets?: number[] };
export type MyLevels = { wealth: Level; host: Level };

/** How far through the current level (0–1), and how much is left to the next one (null at the top). */
export function levelProgress(l: Level): { pct: number; toGo: number | null } {
  if (l.next == null) return { pct: 1, toGo: null };
  const span = Math.max(1, l.next - l.current);
  return { pct: Math.min(1, Math.max(0, (l.amount - l.current) / span)), toGo: Math.max(0, l.next - l.amount) };
}

/** Groups of ten levels for the explanation list: [{ from: 1, to: 10 }, { from: 11, to: 20 }, ...]. */
export function levelRanges(max: number, size = 10): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (let from = 1; from <= max; from += size) out.push({ from, to: Math.min(max, from + size - 1) });
  return out;
}

/** The group that holds a given level. */
export function rangeOf(level: number, size = 10): number {
  return Math.floor((Math.max(1, level) - 1) / size);
}
