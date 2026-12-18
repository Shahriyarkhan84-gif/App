import type { QueueRow } from '@/components/admin/Dashboard';

export type PortalHost = {
  user_id: string; display_name: string | null; username: string | null; avatar_url: string | null; user_number: number | null;
  verification_status: string; status: string; live: boolean | null; earnings_lifetime: number | null;
};
export type PortalApplication = { id: string; user_id: string; full_name: string; user_number: number | null; status: 'approved' | 'in_review' | 'declined'; created_at: string; phone: string | null };
export type Portal = {
  agency: { id: string; name: string; code: string; status: string };
  role: 'admin' | 'manager' | 'agent';
  stats: { hosts: number; verified: number; live_now: number; in_review: number; earnings_lifetime: number | null };
  hosts: PortalHost[];
  applications: PortalApplication[];
};

/** Option B's "needs your attention" queue for the agency console (owner picked 18 Dec 2026, all four
 * consoles): a suspended agency is the one truly urgent item; applications and unverified hosts are
 * real counts already in `Portal`/`Portal.hosts` — nothing here is invented. Kept out of `agency.tsx`
 * (no Clerk/Supabase/expo-router imports) so it's unit-tested without rendering, the same lesson as
 * `ConsoleTopNav`. */
export function agencyDashboardRows(portal: Portal): Omit<QueueRow, 'onPress'>[] {
  const rank = { high: 3, medium: 2, low: 1, ok: 0 } as const;
  const rows: Omit<QueueRow, 'onPress'>[] = [];
  if (portal.agency.status !== 'active') {
    rows.push({ key: 'suspended', icon: 'alert-circle-outline', label: 'Agency suspended', detail: 'Contact support to reactivate', severity: 'high' });
  }
  const inReview = portal.stats.in_review;
  rows.push({ key: 'applications', icon: 'document-text-outline', label: 'Host applications', detail: inReview ? `${inReview} in review` : 'None waiting', severity: inReview > 0 ? 'medium' : 'ok' });
  const unverified = portal.hosts.filter((h) => h.status === 'active' && h.verification_status !== 'approved').length;
  rows.push({ key: 'verify', icon: 'checkbox-outline', label: 'Hosts awaiting verification', detail: unverified ? `${unverified} pending` : 'None waiting', severity: unverified > 0 ? 'medium' : 'ok' });
  return rows.sort((a, b) => rank[b.severity] - rank[a.severity]);
}

/** Top hosts by lifetime earnings (real `Portal.hosts` data, already fetched) — the Dashboard tab's
 * de-emphasized rollup under Option B, replacing an invented leaderboard. */
export function topHostsByEarnings(hosts: PortalHost[], limit = 3) {
  return hosts.filter((h) => h.earnings_lifetime != null)
    .sort((a, b) => (b.earnings_lifetime ?? 0) - (a.earnings_lifetime ?? 0))
    .slice(0, limit);
}
