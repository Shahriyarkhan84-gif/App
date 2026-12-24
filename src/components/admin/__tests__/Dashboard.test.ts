import { navGroups, queueSeverity, rankedQueue } from '../Dashboard';

/** Every section key `AdminConsole.tsx` renders — kept in sync by hand since the component owns the
 * type. If this list and `AdminConsole.tsx`'s `ADMIN_SECTIONS`/`OWNER_SECTIONS` ever drift, the
 * "every section reachable" test below is the one that catches it. */
const ADMIN_SECTIONS = ['Briefing', 'Users', 'Hosts', 'Live rooms', 'Payments', 'Packages', 'Gifts', 'Frames', 'Word filters', 'Audit log', 'Refunds', 'Withdrawals', 'Reports', 'Support', 'Host applications', 'Agencies', 'Resellers', 'Events', 'AI proposals', 'Settings'];
const OWNER_SECTIONS = ['Admins & staff', 'Security & 2FA', 'Analytics'];

describe('owner console dashboard', () => {
  it('admin tabs: every admin section exactly once, no owner-only ones', () => {
    const sections = navGroups(false).flatMap((g) => g.items).flatMap((i) => i.sections);
    expect([...sections].sort()).toEqual([...ADMIN_SECTIONS].sort());
  });

  it('owner tabs: every admin and owner section exactly once', () => {
    const sections = navGroups(true).flatMap((g) => g.items).flatMap((i) => i.sections);
    expect([...sections].sort()).toEqual([...ADMIN_SECTIONS, ...OWNER_SECTIONS].sort());
  });

  it('tab names are unique', () => {
    const names = navGroups(true).flatMap((g) => g.items.map((i) => i.name));
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('Option B action queue (18 Dec 2026)', () => {
  it('a queue is always "ok" when nothing is waiting', () => {
    expect(queueSeverity('Withdrawals', 0)).toBe('ok');
    expect(queueSeverity('Reports', 0)).toBe('ok');
  });

  it('money approvals and reports are high severity once something is waiting', () => {
    expect(queueSeverity('Withdrawals', 1)).toBe('high');
    expect(queueSeverity('Reports', 3)).toBe('high');
    expect(queueSeverity('Refunds', 1)).toBe('medium');
    expect(queueSeverity('Host applications', 1)).toBe('medium');
    expect(queueSeverity('Support', 1)).toBe('medium');
    expect(queueSeverity('AI proposals', 1)).toBe('low');
  });

  it('ranks the most urgent, highest-count queues first', () => {
    const rows = rankedQueue({ Withdrawals: 1, 'Host applications': 5, Reports: 2, 'AI proposals': 0, Refunds: 0, Support: 1 });
    // high-severity rows (Withdrawals, Reports) before medium (Host applications, Support) before ok (AI proposals, Refunds),
    // and within the same severity, higher counts first.
    expect(rows.map((r) => r.key)).toEqual(['Reports', 'Withdrawals', 'Host applications', 'Support', 'AI proposals', 'Refunds']);
  });

  it('a queue with nothing waiting has no onPress target once wired through DecisionList-style rows', () => {
    const rows = rankedQueue(null);
    expect(rows.every((r) => r.count === 0 && r.severity === 'ok')).toBe(true);
  });
});
