// Health check decisions (owner, 10 Dec 2026: the "AI self-healing & monitoring" layer, safe parts).
// Pure functions so they can be tested without the network; health-check/index.ts does the calls.

export type Check = { name: string; ok: boolean; ms: number; detail?: string };
export type Fixes = { paymentsCredited: number; paymentsFailed: number; staleRoomsEnded: number; proposals: number };

/** One run's verdict: ok only when every check passed. */
export function summarize(checks: Check[]) {
  const failed = checks.filter((c) => !c.ok).map((c) => c.name);
  return { ok: failed.length === 0, failed };
}

/**
 * Whether to message the owner after this run. Alert when something breaks, when it recovers, and
 * every 12th failing run in a row (once an hour at one run per 5 minutes) while it stays broken.
 * `failStreak` counts consecutive failing runs before this one.
 */
export function shouldAlert(prevOk: boolean | null, nowOk: boolean, failStreak: number): 'down' | 'recovered' | 'still_down' | null {
  if (!nowOk && prevOk !== false) return 'down';
  if (nowOk && prevOk === false) return 'recovered';
  if (!nowOk && (failStreak + 1) % 12 === 0) return 'still_down';
  return null;
}

/**
 * Live rooms the database still shows as live but LiveKit no longer has, and that have been quiet
 * for at least `graceMs` (so a room that is just starting isn't touched). Ending them only does what
 * LiveKit's own "room finished" event would have done.
 */
export function staleRooms(
  dbLive: { livekit_room: string; updated_at: string }[],
  livekitRooms: string[],
  now: number,
  graceMs = 5 * 60_000,
) {
  const open = new Set(livekitRooms);
  return dbLive.filter((r) => !open.has(r.livekit_room) && now - Date.parse(r.updated_at) >= graceMs).map((r) => r.livekit_room);
}

/** The weekly report's numbers from the stored runs. */
export function weeklyStats(runs: { ok: boolean; checks: Check[]; fixes: Partial<Fixes> | null }[]) {
  const total = runs.length;
  const okRuns = runs.filter((r) => r.ok).length;
  const failures: Record<string, number> = {};
  for (const r of runs) for (const c of r.checks ?? []) if (!c.ok) failures[c.name] = (failures[c.name] ?? 0) + 1;
  const sum = (k: keyof Fixes) => runs.reduce((n, r) => n + Number(r.fixes?.[k] ?? 0), 0);
  return {
    runs: total,
    uptimePct: total ? Math.round((okRuns / total) * 1000) / 10 : null,
    failures,
    fixes: { paymentsCredited: sum('paymentsCredited'), paymentsFailed: sum('paymentsFailed'), staleRoomsEnded: sum('staleRoomsEnded'), proposals: sum('proposals') },
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Plain HTML for the alert email. */
export function alertHtml(kind: 'down' | 'recovered' | 'still_down', checks: Check[]) {
  const head = kind === 'recovered' ? 'Zynalive is healthy again' : kind === 'down' ? 'Something in Zynalive is down' : 'Zynalive is still having a problem';
  const rows = checks.map((c) => `<tr><td>${c.ok ? '✅' : '❌'}</td><td>${esc(c.name)}</td><td>${c.ms} ms</td><td>${esc(c.detail ?? '')}</td></tr>`).join('');
  return `<h2>${head}</h2><table cellpadding="6">${rows}</table><p>Checked every 5 minutes by the health-check function.</p>`;
}
