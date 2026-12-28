import { describe, expect, it } from 'vitest';

import { nextMidnightPKT } from '../src/phoneAuth';

describe('nextMidnightPKT', () => {
  it('gives today\'s 00:00 PKT (19:00 UTC the previous day) when still before it', () => {
    expect(nextMidnightPKT(new Date('2026-12-27T06:59:00Z')).toISOString()).toBe('2026-12-27T19:00:00.000Z');
  });
  it('rolls over to tomorrow once past today\'s midnight PKT', () => {
    expect(nextMidnightPKT(new Date('2026-12-27T19:00:00Z')).toISOString()).toBe('2026-12-28T19:00:00.000Z');
    expect(nextMidnightPKT(new Date('2026-12-27T23:00:00Z')).toISOString()).toBe('2026-12-28T19:00:00.000Z');
  });
  it('crosses a month and year boundary correctly', () => {
    expect(nextMidnightPKT(new Date('2026-12-31T20:00:00Z')).toISOString()).toBe('2027-01-01T19:00:00.000Z');
  });
});
