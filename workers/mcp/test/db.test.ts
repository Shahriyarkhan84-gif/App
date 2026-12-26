// The D1 binding itself can't be scoped to read-only, so this is the no-writes check db.ts's own
// comment refers to: every query this module issues must be a SELECT, never an INSERT/UPDATE/DELETE/DDL.
import { describe, expect, it } from 'vitest';

import * as db from '../src/db';

describe('db.ts has no write path', () => {
  it('every query helper issues only SELECT statements', async () => {
    const queries: string[] = [];
    const fakeDb = {
      prepare(sql: string) {
        queries.push(sql);
        const terminal = { first: async () => null, all: async () => ({ results: [] }) };
        return { ...terminal, bind: () => terminal };
      },
    } as unknown as Parameters<typeof db.myProfile>[0];

    await db.profileByNumber(fakeDb, 1);
    await db.myProfile(fakeDb, 'user_1');
    await db.liveRooms(fakeDb, 10);
    await db.giftCatalog(fakeDb);

    expect(queries.length).toBeGreaterThan(0);
    for (const sql of queries) {
      expect(sql.trim().toUpperCase().startsWith('SELECT')).toBe(true);
      expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b/i);
    }
  });
});
