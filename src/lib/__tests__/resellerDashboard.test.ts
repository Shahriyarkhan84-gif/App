import { sentSummary, type StockEntry } from '../resellerDashboard';

let nextId = 1;
function entry(kind: StockEntry['kind'], delta: number, created_at: string): StockEntry {
  return { id: nextId++, delta, kind, stock_after: 0, recipient_number: null, recipient_name: null, created_at };
}

describe('reseller dashboard sentSummary (Option B, 18 Dec 2026)', () => {
  const now = new Date('2026-12-18T12:00:00Z');

  it('sums only "sent" entries, ignoring stock_added/stock_removed', () => {
    const entries: StockEntry[] = [
      entry('sent', -100, '2026-12-18T09:00:00Z'),
      entry('stock_added', 500, '2026-12-18T08:00:00Z'),
      entry('stock_removed', -50, '2026-12-18T07:00:00Z'),
    ];
    expect(sentSummary(entries, now)).toEqual({ today: 100, week: 100 });
  });

  it('counts today separately from the rolling 7-day week window', () => {
    const entries: StockEntry[] = [
      entry('sent', -100, '2026-12-18T09:00:00Z'), // today
      entry('sent', -200, '2026-12-15T09:00:00Z'), // this week, not today
      entry('sent', -300, '2026-12-01T09:00:00Z'), // outside the week
    ];
    expect(sentSummary(entries, now)).toEqual({ today: 100, week: 300 });
  });

  it('returns zeros when there is no sent history', () => {
    expect(sentSummary([], now)).toEqual({ today: 0, week: 0 });
  });
});
