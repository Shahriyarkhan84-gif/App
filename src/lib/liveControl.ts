/** The host's Live control panel: tabs, goal amounts and small display helpers. */
export type ControlTab = 'goal' | 'pin' | 'stats' | 'managers' | 'viewers';

export const CONTROL_TABS: readonly { id: ControlTab; label: string; icon: string }[] = [
  { id: 'goal', label: 'Goal', icon: 'flag-outline' },
  { id: 'pin', label: 'Pin', icon: 'pin-outline' },
  { id: 'stats', label: 'Stats', icon: 'stats-chart-outline' },
  { id: 'managers', label: 'Managers', icon: 'shield-checkmark-outline' },
  { id: 'viewers', label: 'Viewers', icon: 'eye-outline' },
];

export const GOAL_AMOUNTS = [10_000, 50_000, 100_000, 500_000] as const;
export const PIN_MAX = 120;
export const GOAL_LABEL_MAX = 40;

/** Share of the goal reached, 0–1 (never more than 1), and whether it is done. */
export function goalProgress(progress: number, target: number) {
  const share = target > 0 ? Math.min(1, Math.max(0, progress / target)) : 0;
  return { share, done: target > 0 && progress >= target };
}

/** "1:42:07" / "12:05" since the live started. */
export function liveDuration(startedAt: string | null, now = Date.now()): string {
  if (!startedAt) return '0:00';
  const s = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

/** Swipe from the left edge opens the panel; a swipe to the left closes it. */
export function edgeSwipe(dx: number, dy: number): 'open' | 'close' | null {
  if (Math.abs(dx) < 50 || Math.abs(dy) > Math.abs(dx)) return null;
  return dx > 0 ? 'open' : 'close';
}

/** Parse a typed 8-digit ID (spaces allowed). */
export function parseUserNumber(text: string): number | null {
  const d = text.replace(/\s/g, '');
  return /^\d{6,12}$/.test(d) ? Number(d) : null;
}
