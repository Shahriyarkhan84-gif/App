/** A host withdrawal as the app reads it (withdrawals table, own rows). */
export type Withdrawal = {
  id: string; coins: number; amount_minor: number; currency: string; status: string; auto: boolean;
  review_note: string | null; created_at: string; payout_method?: { type?: string; account?: string } | null;
};

/** What the host sees for each withdrawal; automatic payouts read "Sending" until they're paid. */
export function statusLabel(w: Pick<Withdrawal, 'status' | 'auto'>) {
  if (w.status === 'sending' || (w.status === 'approved' && w.auto)) return 'Sending';
  if (w.status === 'requested') return 'In review';
  return w.status === 'approved' ? 'Approved' : w.status === 'paid' ? 'Paid' : 'Rejected';
}
