import { dayHeading, groupByDay, toVisitorsPage, type Visitor } from '../visitors';

const now = new Date(2026, 10, 5, 15, 0);
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).toISOString();
const v = (id: string, when: string): Visitor => ({ viewer_id: id, display_name: id, username: null, avatar_url: null, user_number: 1, last_at: when, diamonds_bought: 0 });

it('heads days as Today, Yesterday, then the date', () => {
  expect(dayHeading(at(2026, 10, 5, 9), now)).toBe('Today');
  expect(dayHeading(at(2026, 10, 4, 23), now)).toBe('Yesterday');
  expect(dayHeading(at(2026, 10, 3), now)).toMatch(/3/);
});

it('groups newest-first visitors under their day', () => {
  const g = groupByDay([v('a', at(2026, 10, 5, 10)), v('b', at(2026, 10, 5, 8)), v('c', at(2026, 10, 4)), v('d', at(2026, 10, 2))], now);
  expect(g.map((x) => [x.day, x.visitors.map((y) => y.viewer_id)])).toEqual([
    ['Today', ['a', 'b']], ['Yesterday', ['c']], [expect.stringMatching(/2/), ['d']],
  ]);
});

it('reads both the new answer and the old plain list', () => {
  const page = { total: 3, today: 1, visitors: [] };
  expect(toVisitorsPage(page, now)).toBe(page);
  const old = toVisitorsPage([
    { viewer_id: 'a', display_name: 'A', username: null, avatar_url: null, user_number: 1, last_visit: '2026-11-05', visits: 2 },
    { viewer_id: 'b', display_name: 'B', username: null, avatar_url: null, user_number: 2, last_visit: '2026-11-03', visits: 1 },
  ], now);
  expect(old.total).toBe(3);
  expect(old.today).toBe(1);
  expect(old.visitors.map((v) => v.viewer_id)).toEqual(['a', 'b']);
});
