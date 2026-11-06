import { edgeSwipe, goalProgress, liveDuration, parseUserNumber } from '../liveControl';

it('goal progress is capped and knows when it is done', () => {
  expect(goalProgress(32_400, 50_000)).toEqual({ share: 0.648, done: false });
  expect(goalProgress(60_000, 50_000)).toEqual({ share: 1, done: true });
  expect(goalProgress(10, 0)).toEqual({ share: 0, done: false });
});

it('formats live time', () => {
  const start = '2026-11-06T10:00:00Z';
  expect(liveDuration(start, Date.parse('2026-11-06T10:12:05Z'))).toBe('12:05');
  expect(liveDuration(start, Date.parse('2026-11-06T11:42:07Z'))).toBe('1:42:07');
  expect(liveDuration(null)).toBe('0:00');
});

it('reads edge swipes', () => {
  expect(edgeSwipe(120, 10)).toBe('open');
  expect(edgeSwipe(-90, 5)).toBe('close');
  expect(edgeSwipe(20, 2)).toBeNull();
  expect(edgeSwipe(60, 200)).toBeNull();
});

it('parses IDs', () => {
  expect(parseUserNumber('9831 7171')).toBe(98317171);
  expect(parseUserNumber('abc')).toBeNull();
});
