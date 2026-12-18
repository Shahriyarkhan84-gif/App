import { agencyDashboardRows, topHostsByEarnings, type Portal } from '../agencyDashboard';

const basePortal: Portal = {
  agency: { id: 'a1', name: 'Agency', code: '1234', status: 'active' },
  role: 'admin',
  stats: { hosts: 3, verified: 2, live_now: 1, in_review: 0, earnings_lifetime: 1000 },
  hosts: [
    { user_id: '1', display_name: 'Aiza', username: null, avatar_url: null, user_number: 1, verification_status: 'approved', status: 'active', live: false, earnings_lifetime: 12400 },
    { user_id: '2', display_name: 'Noor', username: null, avatar_url: null, user_number: 2, verification_status: 'approved', status: 'active', live: false, earnings_lifetime: 9800 },
    { user_id: '3', display_name: 'Zain', username: null, avatar_url: null, user_number: 3, verification_status: 'in_review', status: 'active', live: false, earnings_lifetime: null },
    { user_id: '4', display_name: 'Unapproved', username: null, avatar_url: null, user_number: 4, verification_status: 'pending', status: 'active', live: false, earnings_lifetime: null },
  ],
  applications: [],
};

describe('agency dashboard (Option B, 18 Dec 2026)', () => {
  it('flags a suspended agency as the most urgent row', () => {
    const rows = agencyDashboardRows({ ...basePortal, agency: { ...basePortal.agency, status: 'suspended' } });
    expect(rows[0].key).toBe('suspended');
    expect(rows[0].severity).toBe('high');
  });

  it('counts real pending applications and unverified active hosts, nothing invented', () => {
    const rows = agencyDashboardRows({ ...basePortal, stats: { ...basePortal.stats, in_review: 2 } });
    const apps = rows.find((r) => r.key === 'applications')!;
    const verify = rows.find((r) => r.key === 'verify')!;
    expect(apps.detail).toBe('2 in review');
    expect(apps.severity).toBe('medium');
    // 2 active hosts are not yet approved (Zain in_review, Unapproved pending)
    expect(verify.detail).toBe('2 pending');
    expect(verify.severity).toBe('medium');
  });

  it('reports "none waiting" with ok severity when a queue is empty', () => {
    const rows = agencyDashboardRows(basePortal);
    const apps = rows.find((r) => r.key === 'applications')!;
    expect(apps.detail).toBe('None waiting');
    expect(apps.severity).toBe('ok');
  });

  it('ranks top hosts by lifetime earnings, dropping hosts with no earnings figure', () => {
    const top = topHostsByEarnings(basePortal.hosts, 2);
    expect(top.map((h) => h.display_name)).toEqual(['Aiza', 'Noor']);
  });
});
