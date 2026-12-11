// Pure helpers for the Cloudflare D1 public cache (edge-cache-sync). Only public, non-money data is
// copied: live rooms, the active gift catalog and current events. Never balances, payments or roles.

export type LiveRoom = { id: string; host_id: string; host_name: string | null; title: string | null; category: string | null;
  cover_url: string | null; viewer_count: number | null; mode: string | null; updated_at: string | null };
export type Gift = { id: number; name: string; icon: string | null; image: string | null; coin_price: number; category: string | null;
  section: string | null; sort: number | null; regions: string[] | null };
export type EventRow = { id: string; title: string; description: string | null; kind: string | null; region: string | null;
  starts_at: string | null; ends_at: string | null; status: string | null };

/** SQLite literal: NULL, a whole number, or a quoted string with quotes doubled. */
export function lit(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.trunc(v)) : 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

const insert = (table: string, cols: string[], rows: Record<string, unknown>[]) =>
  rows.length === 0 ? '' : `INSERT INTO ${table} (${cols.join(', ')}) VALUES ${rows.map((r) => `(${cols.map((c) => lit(r[c])).join(', ')})`).join(', ')};`;

/** One SQL script that replaces the whole cache (each table emptied, then refilled) and stamps the sync time. */
export function buildSyncSql(rooms: LiveRoom[], gifts: Gift[], events: EventRow[], now: string): string {
  return [
    'DELETE FROM live_rooms;',
    insert('live_rooms', ['id', 'host_id', 'host_name', 'title', 'category', 'cover_url', 'viewer_count', 'mode', 'updated_at'], rooms),
    'DELETE FROM gifts;',
    insert('gifts', ['id', 'name', 'icon', 'image', 'coin_price', 'category', 'section', 'sort', 'regions'],
      gifts.map((g) => ({ ...g, regions: g.regions ? JSON.stringify(g.regions) : null }))),
    'DELETE FROM events;',
    insert('events', ['id', 'title', 'description', 'kind', 'region', 'starts_at', 'ends_at', 'status'], events),
    `INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('last_sync', ${lit(now)});`,
  ].filter(Boolean).join('\n');
}
