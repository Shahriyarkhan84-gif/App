import { statusLabel } from '../withdrawals';

describe('statusLabel', () => {
  it('names each withdrawal state', () => {
    expect(statusLabel({ status: 'requested', auto: false })).toBe('In review');
    expect(statusLabel({ status: 'approved', auto: true })).toBe('Sending');
    expect(statusLabel({ status: 'approved', auto: false })).toBe('Approved');
    expect(statusLabel({ status: 'paid', auto: false })).toBe('Paid');
    expect(statusLabel({ status: 'rejected', auto: false })).toBe('Rejected');
  });
});
