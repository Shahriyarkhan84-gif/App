import type { TransferEntry } from '@/components/DiamondTransfer';

export type StockEntry = Omit<TransferEntry, 'after'> & { stock_after: number };

export function sentSummary(entries: StockEntry[], now = new Date()) {
  const startOfDay = new Date(now); startOfDay.setHours(0, 0, 0, 0);
  const startOfWeek = new Date(startOfDay); startOfWeek.setDate(startOfWeek.getDate() - 6);
  let today = 0, week = 0;
  for (const e of entries) {
    if (e.kind !== 'sent') continue;
    const at = new Date(e.created_at);
    const amount = Math.abs(e.delta);
    if (at >= startOfWeek) week += amount;
    if (at >= startOfDay) today += amount;
  }
  return { today, week };
}
