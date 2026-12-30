// Copies public, non-money data to the Cloudflare D1 database `zynalive-cache` every minute (pg_cron,
// header x-health-key, owner 11 Dec 2026: "R2 + D1"). Supabase stays the source of truth; D1 is a
// read-only copy the website can read fast from Cloudflare. Without CLOUDFLARE_API_TOKEN it does nothing.
import { json } from '../_shared/cors.ts';
import { buildSyncSql, type EventRow, type Gift, type LiveRoom } from '../_shared/edge_cache.ts';
import { fetchTimeout } from '../_shared/http.ts';
import { adminClient } from '../_shared/supabase.ts';

const D1_DEFAULT = '479f666f-f596-478c-ada1-9048ba6846a4';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: { code: 'method_not_allowed', message: 'Use POST' } }, 405);
  const db = adminClient();
  const { data: keyOk } = await db.rpc('internal_health_key_ok', { p_key: req.headers.get('x-health-key') ?? '' });
  if (keyOk !== true) return json({ error: { code: 'forbidden', message: 'forbidden' } }, 403);

  const token = Deno.env.get('CLOUDFLARE_API_TOKEN'), account = Deno.env.get('R2_ACCOUNT_ID');
  const d1 = Deno.env.get('D1_DATABASE_ID') ?? D1_DEFAULT;
  if (!token || !account) return json({ skipped: 'not_configured' });

  const [rooms, gifts, events] = await Promise.all([
    db.from('rooms').select('id,host_id,title,category,cover_url,viewer_count,mode,updated_at').eq('status', 'live').order('viewer_count', { ascending: false }).limit(200),
    db.from('gift_catalog').select('id,name,icon,image,coin_price,category,section,sort,regions').eq('active', true).order('sort'),
    db.from('events').select('id,title,description,kind,region,starts_at,ends_at,status').eq('status', 'scheduled').gt('ends_at', new Date().toISOString()).order('starts_at').limit(100),
  ]);
  for (const r of [rooms, gifts, events]) if (r.error) { console.error(r.error); return json({ error: { code: 'read_failed', message: 'read failed' } }, 500); }

  const hostIds = [...new Set((rooms.data ?? []).map((r) => r.host_id))];
  const { data: profiles } = hostIds.length
    ? await db.from('profiles').select('id,display_name,username').in('id', hostIds)
    : { data: [] as { id: string; display_name: string | null; username: string | null }[] };
  const names = new Map((profiles ?? []).map((p) => [p.id, p.display_name ?? p.username ?? null]));
  const live: LiveRoom[] = (rooms.data ?? []).map((r) => ({ ...r, host_name: names.get(r.host_id) ?? null }));

  const sql = buildSyncSql(live, (gifts.data ?? []) as Gift[], (events.data ?? []) as EventRow[], new Date().toISOString());
  const res = await fetchTimeout(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${d1}/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ sql }),
  }, 15_000);
  if (!res.ok) { console.error('D1 write failed', res.status, (await res.text()).slice(0, 300)); return json({ error: { code: 'd1_failed', message: 'D1 write failed' } }, 502); }
  return json({ ok: true, rooms: live.length, gifts: gifts.data?.length ?? 0, events: events.data?.length ?? 0 });
});
