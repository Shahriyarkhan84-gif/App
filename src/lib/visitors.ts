export type Visitor = {
  viewer_id: string; display_name: string | null; username: string | null; avatar_url: string | null;
  user_number: number; last_at: string; diamonds_bought: number;
};
export type VisitorsPage = { total: number; today: number; visitors: Visitor[] };

const localDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Day heading for a visit: "Today", "Yesterday", or the date ("3 Nov 2026"), in the phone's time zone. */
export function dayHeading(at: string, now = new Date()): string {
  const d = new Date(at);
  const days = Math.round((localDay(now) - localDay(d)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "3:38 pm" for the row. */
export function visitTime(at: string): string {
  return new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** Newest-first visitors split under day headings, keeping the order. */
export function groupByDay(visitors: Visitor[], now = new Date()): { day: string; visitors: Visitor[] }[] {
  const out: { day: string; visitors: Visitor[] }[] = [];
  for (const v of visitors) {
    const day = dayHeading(v.last_at, now);
    if (out.length && out[out.length - 1].day === day) out[out.length - 1].visitors.push(v);
    else out.push({ day, visitors: [v] });
  }
  return out;
}

/** Old server (before 20261105090000_visitors_page.sql) answered a plain list with visit days only. */
type OldRow = { viewer_id: string; display_name: string | null; username: string | null; avatar_url: string | null; user_number: number; last_visit: string; visits: number };

/** Accepts both the new `{ total, today, visitors }` answer and the old list, so the page never breaks. */
export function toVisitorsPage(raw: unknown, now = new Date()): VisitorsPage {
  if (raw && !Array.isArray(raw) && typeof raw === 'object') return raw as VisitorsPage;
  const rows = (Array.isArray(raw) ? raw : []) as OldRow[];
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return {
    total: rows.reduce((n, r) => n + Number(r.visits ?? 0), 0),
    today: rows.filter((r) => r.last_visit === today).length,
    visitors: rows.slice(0, 30).map((r) => ({
      viewer_id: r.viewer_id, display_name: r.display_name, username: r.username, avatar_url: r.avatar_url, user_number: r.user_number,
      last_at: new Date(`${r.last_visit}T12:00:00`).toISOString(), diamonds_bought: 0,
    })),
  };
}
