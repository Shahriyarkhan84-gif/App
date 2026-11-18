/** A reseller transfer, as the server recorded it (my_reseller_stock entries). */
export type SlipEntry = { id: number; delta: number; created_at: string; recipient_number: number | null; recipient_name: string | null };
export type SlipSender = { name: string; number: number };

/** Reference number printed on the slip: the transfer entry's id, e.g. ZL-R-0001829. */
export function slipReference(id: number): string {
  return `ZL-R-${String(id).padStart(7, '0')}`;
}

/** "24 Oct 2026, 6:58 pm" in the phone's time zone. */
export function slipDate(at: string): string {
  const d = new Date(at);
  return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

/** The rows on the slip, in order. Only facts from the server record: nothing typed in by hand. */
export function slipRows(e: SlipEntry, sender: SlipSender): [string, string][] {
  return [
    ['Buyer ID', e.recipient_number ? String(e.recipient_number) : '—'],
    ['Buyer name', e.recipient_name ?? '—'],
    ['Diamonds', Math.abs(e.delta).toLocaleString()],
    ['Date', slipDate(e.created_at)],
    ['Reference no', slipReference(e.id)],
    ['Sent by', `${sender.name} · ${sender.number}`],
    ['Status', 'Delivered ✓'],
  ];
}

/** Text version for Share (WhatsApp etc.). */
export function slipText(e: SlipEntry, sender: SlipSender, brandName: string): string {
  return [`${brandName} · Diamonds sent ✓`, ...slipRows(e, sender).map(([k, v]) => `${k}: ${v}`)].join('\n');
}

/** The highest entry id in a list (0 when empty). */
export function newestEntryId(entries: { id: number }[]): number {
  return entries.reduce((m, e) => Math.max(m, e.id), 0);
}

/** The newest "sent" transfer that is newer than `afterId`, or null while the list hasn't caught up yet. */
export function newSentEntry<T extends { id: number; kind: string }>(entries: T[], afterId: number): T | null {
  return entries.filter((e) => e.kind === 'sent' && e.id > afterId).sort((a, b) => b.id - a.id)[0] ?? null;
}
