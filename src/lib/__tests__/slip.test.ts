import { newestEntryId, newSentEntry, slipReference, slipRows, slipText } from '../slip';

const entry = { id: 1829, delta: -700400, created_at: '2026-10-24T13:58:08Z', recipient_number: 64924742, recipient_name: 'Mr Wrong Number' };
const sender = { name: 'Shahriyar', number: 98317171 };

it('the reference is the transfer entry', () => {
  expect(slipReference(1829)).toBe('ZL-R-0001829');
});

it('rows come only from the record', () => {
  const rows = Object.fromEntries(slipRows(entry, sender));
  expect(rows['Buyer ID']).toBe('64924742');
  expect(rows['Buyer name']).toBe('Mr Wrong Number');
  expect(rows.Diamonds).toBe((700400).toLocaleString());
  expect(rows['Reference no']).toBe('ZL-R-0001829');
  expect(rows['Sent by']).toBe('Shahriyar · 98317171');
  expect(rows).not.toHaveProperty('Payment Paid');
});

it('share text lists every row', () => {
  const t = slipText(entry, sender, 'Zynalive');
  expect(t.split('\n')[0]).toBe('Zynalive · Diamonds sent ✓');
  expect(t).toContain('Reference no: ZL-R-0001829');
});

describe('slip after a send', () => {
  const old = [{ id: 3, kind: 'sent' }, { id: 2, kind: 'stock_added' }];
  it('waits while the list still shows only older transfers', () => {
    expect(newSentEntry(old, newestEntryId(old))).toBeNull();
  });
  it('picks the new transfer once the list has it', () => {
    const fresh = [{ id: 4, kind: 'sent' }, ...old];
    expect(newSentEntry(fresh, 3)?.id).toBe(4);
  });
  it('ignores stock top-ups', () => {
    expect(newSentEntry([{ id: 5, kind: 'stock_added' }, ...old], 3)).toBeNull();
  });
});
