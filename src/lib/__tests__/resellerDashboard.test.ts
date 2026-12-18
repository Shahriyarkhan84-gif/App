import { sentSummary, type StockEntry } from '../resellerDashboard';

let nextId = 1;
function entry(kind: StockEntry['kind'], delta: number, created_at: string): StockEntry {
  return { id: nextId++, delta, kind, stock_after: 0, recipient_number: null, recipient_name: null, created_at };
}

describe('reseller dashboard sentSummary (Option B, 18 Dec 2026)', () => {
  // Built with the local Date constructor (not a "Z" string) so this test passes in any time zone.
  const now = new Date(2026, 11, 18, 12, 0, 0);

  it('sums only "sent" entries, ignoring stock_added/stock_removed', () => {
    const entries: StockEntry[] = [
      entry('sent', -100, new Date(2026, 11, 18, 9).toISOString()),
      entry('stock_added', 500, new Date(2026, 11, 18, 8).toISOString()),
      entry('stock_removed', -50, new Date(2026, 11, 18, 7).toISOString()),
    ];
    expect(sentSummary(entries, now)).toEqual({ today: 100, week: 100 });
  });

  it('counts today separately from the rolling 7-day week window', () => {
    const entries: StockEntry[] = [
      entry('sent', -100, new Date(2026, 11, 18, 9).toISOString()), // today
      entry('sent', -200, new Date(2026, 11, 15, 9).toISOString()), // this week, not today
      entry('sent', -300, new Date(2026, 11, 1, 9).toISOString()), // outside the week
    ];
    expect(sentSummary(entries, now)).toEqual({ today: 100, week: 300 });
  });

  it('returns zeros when there is no sent history', () => {
    expect(sentSummary([], now)).toEqual({ today: 0, week: 0 });
  });
});
