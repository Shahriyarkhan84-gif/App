import { visitDay } from '../visitors';

const today = new Date(2026, 10, 5, 15, 0);
it('says Today, Yesterday, n days ago, then the date', () => {
  expect(visitDay('2026-11-05', today)).toBe('Today');
  expect(visitDay('2026-11-04', today)).toBe('Yesterday');
  expect(visitDay('2026-11-01', today)).toBe('4 days ago');
  expect(visitDay('2026-10-20', today)).toMatch(/20/);
});
