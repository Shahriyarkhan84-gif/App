import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

import { buildSyncSql, lit } from './edge_cache.ts';

Deno.test('lit escapes quotes and handles null and numbers', () => {
  assertEquals(lit(null), 'NULL');
  assertEquals(lit(undefined), 'NULL');
  assertEquals(lit(42.9), '42');
  assertEquals(lit(Number.NaN), 'NULL');
  assertEquals(lit("Ayesha's live'); DROP TABLE gifts; --"), "'Ayesha''s live''); DROP TABLE gifts; --'");
});

Deno.test('buildSyncSql replaces every table and stamps the time', () => {
  const sql = buildSyncSql(
    [{ id: 'r1', host_id: 'u1', host_name: "O'Neil", title: 'Hi', category: null, cover_url: null, viewer_count: 3, mode: 'solo', updated_at: null }],
    [{ id: 7, name: 'Rose', icon: null, image: null, coin_price: 10, category: null, section: null, sort: 1, regions: ['PK'] }],
    [],
    '2026-12-11T12:00:00Z',
  );
  assertStringIncludes(sql, 'DELETE FROM live_rooms;');
  assertStringIncludes(sql, "'O''Neil'");
  assertStringIncludes(sql, `'["PK"]'`);
  assertStringIncludes(sql, 'DELETE FROM events;');
  assertEquals(sql.includes('INSERT INTO events'), false);
  assertStringIncludes(sql, "('last_sync', '2026-12-11T12:00:00Z')");
});
