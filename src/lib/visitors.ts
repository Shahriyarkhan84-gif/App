/** "Today", "Yesterday", "3 days ago", or the date. `day` is a yyyy-mm-dd visit day. */
export function visitDay(day: string, today = new Date()): string {
  const [y, m, d] = day.split('-').map(Number);
  const then = Date.UTC(y, m - 1, d);
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((now - then) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(then).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
}
