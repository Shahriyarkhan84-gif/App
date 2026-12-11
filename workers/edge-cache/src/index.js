// Zynalive edge cache (Cloudflare Worker, owner 11 Dec 2026: "R2 + D1").
// Read-only JSON from the D1 database `zynalive-cache`, filled every minute by the Supabase Edge
// Function edge-cache-sync. Public, non-money data only: GET /live, /gifts, /events, /health.
// Supabase stays the source of truth; nothing here can change coins, prices, payouts or roles.
const QUERIES = {
  '/live': 'SELECT id, host_id, host_name, title, category, cover_url, viewer_count, mode, updated_at FROM live_rooms ORDER BY viewer_count DESC LIMIT 200',
  '/gifts': 'SELECT id, name, icon, image, coin_price, category, section, sort, regions FROM gifts ORDER BY sort',
  '/events': 'SELECT id, title, description, kind, region, starts_at, ends_at, status FROM events ORDER BY starts_at',
};
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (request.method !== 'GET') return Response.json({ error: 'method_not_allowed' }, { status: 405, headers: CORS });
    const { pathname } = new URL(request.url);
    if (pathname === '/health') {
      const row = await env.DB.prepare("SELECT value FROM sync_meta WHERE key = 'last_sync'").first();
      return Response.json({ ok: true, last_sync: row?.value ?? null }, { headers: { ...CORS, 'Cache-Control': 'no-store' } });
    }
    const sql = QUERIES[pathname];
    if (!sql) return Response.json({ error: 'not_found' }, { status: 404, headers: CORS });
    const { results } = await env.DB.prepare(sql).all();
    // Live rooms change every minute; gifts and events rarely.
    const maxAge = pathname === '/live' ? 15 : 300;
    return Response.json(results, { headers: { ...CORS, 'Cache-Control': `public, max-age=${maxAge}` } });
  },
};
