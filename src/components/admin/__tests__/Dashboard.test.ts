import { greeting, navGroups, waitingTotal } from '../Dashboard';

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

  it('lists every console section exactly once in the sidebar', () => {
    const names = navGroups(false).flatMap((g) => g.items.map((i) => i.name));
    expect(new Set(names).size).toBe(names.length);
    expect(names).toHaveLength(20);
  });

  it('adds the owner-only group, on top of every admin section, only for the owner console', () => {
    const adminNames = navGroups(false).flatMap((g) => g.items.map((i) => i.name));
    const ownerNames = navGroups(true).flatMap((g) => g.items.map((i) => i.name));
    expect(new Set(ownerNames).size).toBe(ownerNames.length);
    expect(ownerNames).toEqual(expect.arrayContaining(adminNames));
    expect(ownerNames).toHaveLength(adminNames.length + 2);
    expect(ownerNames).toEqual(expect.arrayContaining(['Admins & staff', 'Security & 2FA']));
  });
});
