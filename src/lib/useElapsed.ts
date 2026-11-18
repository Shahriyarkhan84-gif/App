import { useEffect, useState } from 'react';

/**
 * How long since `since`, as h:mm:ss (or m:ss under an hour); ticks every second. Paused time is left
 * out (owner, 19 Nov): `pausedMs` already paused, plus the pause running since `pausedSince` (ms).
 */
export function useElapsed(since: string | null | undefined, pausedMs = 0, pausedSince: number | null = null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  if (!since) return '0:00';
  const paused = pausedMs + (pausedSince ? Math.max(0, now - pausedSince) : 0);
  const s = Math.max(0, Math.floor((now - new Date(since).getTime() - paused) / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return h > 0 ? `${h}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
}
