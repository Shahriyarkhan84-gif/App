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

/** Section colours: Wealth (diamonds spent) and Host (diamonds received). */
export const LEVEL_TINT = { wealth: '#06B6D4', host: '#22C55E' } as const;

/** Level groups shown on the level pages, each with its own emblem colour. */
export const LEVEL_TIERS = [
  { name: 'Bronze', from: 1, to: 9, color: '#C8875A', deep: '#8E5A36' },
  { name: 'Silver', from: 10, to: 19, color: '#A7B4C2', deep: '#6B7785' },
  { name: 'Gold', from: 20, to: 29, color: '#F2B33D', deep: '#B07C1E' },
  { name: 'Crystal', from: 30, to: 39, color: '#06B6D4', deep: '#04798D' },
  { name: 'Sapphire', from: 40, to: 50, color: '#2F7FE4', deep: '#1D529A' },
] as const;

/** Index of the level group that holds a level. */
export function tierOf(level: number): number {
  const i = LEVEL_TIERS.findIndex((t) => level >= t.from && level <= t.to);
  return i === -1 ? (level < 1 ? 0 : LEVEL_TIERS.length - 1) : i;
}
