import { describe, expect, it } from 'vitest';

import { nextNoonPKT } from '../src/phoneAuth';

describe('nextNoonPKT', () => {
  it('gives today\'s 12:00 PKT (07:00 UTC) when still before it', () => {
    expect(nextNoonPKT(new Date('2026-12-27T06:59:00Z')).toISOString()).toBe('2026-12-27T07:00:00.000Z');
  });
  it('rolls over to tomorrow once past today\'s 12:00 PKT', () => {
    expect(nextNoonPKT(new Date('2026-12-27T07:00:00Z')).toISOString()).toBe('2026-12-28T07:00:00.000Z');
    expect(nextNoonPKT(new Date('2026-12-27T23:00:00Z')).toISOString()).toBe('2026-12-28T07:00:00.000Z');
  });
  it('crosses a month boundary correctly', () => {
    expect(nextNoonPKT(new Date('2026-12-31T08:00:00Z')).toISOString()).toBe('2027-01-01T07:00:00.000Z');
  });
});
