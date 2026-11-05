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
