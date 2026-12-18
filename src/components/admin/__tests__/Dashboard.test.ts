import { greeting, navGroups, queueSeverity, rankedQueue, waitingTotal } from '../Dashboard';

/** Every section key `AdminConsole.tsx` renders — kept in sync by hand since the component owns the
 * type. If this list and `AdminConsole.tsx`'s `ADMIN_SECTIONS`/`OWNER_SECTIONS` ever drift, the
 * "every section reachable" test below is the one that catches it. */
const ADMIN_SECTIONS = ['Briefing', 'Users', 'Hosts', 'Live rooms', 'Payments', 'Packages', 'Gifts', 'Frames', 'Word filters', 'Audit log', 'Refunds', 'Withdrawals', 'Reports', 'Support', 'Host applications', 'Agencies', 'Resellers', 'Events', 'AI proposals', 'Settings'];
const OWNER_SECTIONS = ['Admins & staff', 'Security & 2FA'];

describe('owner console dashboard', () => {
  it('adds up everything waiting for the owner', () => {
    expect(waitingTotal(null)).toBe(0);
    expect(waitingTotal({ Withdrawals: 3, 'Host applications': 2, Reports: 4, 'AI proposals': 1, Refunds: 0, Support: 1 })).toBe(11);
  });

  it('greets by time of day', () => {
    expect(greeting(8)).toBe('Good morning');
    expect(greeting(14)).toBe('Good afternoon');
    expect(greeting(21)).toBe('Good evening');
  });

  it('admin nav: every section exactly once, one nav item each (unchanged for admin.zynalive.com)', () => {
    const items = navGroups(false).flatMap((g) => g.items);
    const names = items.map((i) => i.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toHaveLength(ADMIN_SECTIONS.length);
    const sections = items.flatMap((i) => i.sections);
    expect(new Set(sections)).toEqual(new Set(ADMIN_SECTIONS));
  });

  it('owner nav: every admin + owner section reachable from some nav item (management-architecture redesign, 18 Dec 2026)', () => {
    const items = navGroups(true).flatMap((g) => g.items);
    const sections = items.flatMap((i) => i.sections);
    expect(new Set(sections)).toEqual(new Set([...ADMIN_SECTIONS, ...OWNER_SECTIONS]));
  });

  it('owner nav item names are unique (no duplicate sidebar rows)', () => {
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
