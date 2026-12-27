// Zynalive backend on Cloudflare Workers (owner, 11 Dec 2026: Clerk for users, Workers for the backend,
// D1 for the database, R2 for photos and files). Phase 1: profiles, follows, blocks, notifications,
// photo uploads and the public catalog. Money (coins, gifts sent, payments, withdrawals) stays on
// the current backend until its rules are rebuilt here and tested. D1 has no row level security, so
// every route checks who is calling: the user id comes only from the verified Clerk token.
import { Hono } from 'hono';
import { cors } from 'hono/cors';

import { bearer, verifyClerk } from './auth';
import type { Env, Vars } from './env';
import { ApiError } from './errors';
import { sendPhoneCode, verifyPhoneCode } from './phoneAuth';
import { verifySvix } from './svix';
import { animationSlug, MAX_IMAGE_BYTES, profilePatch, uploadKey } from './validate';

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

app.use('*', cors({ origin: '*', allowHeaders: ['authorization', 'content-type'], allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'] }));

app.onError((err, c) => {
  if (err instanceof ApiError) return c.json({ error: { code: err.code, message: err.message } }, err.status);
  console.error(err);
  return c.json({ error: { code: 'internal', message: 'Something went wrong' } }, 500);
});

/** Creates a profile with a fresh random 8-digit Zynalive ID; does nothing if it already exists. */
export async function createProfile(env: Env, id: string, d: { username?: string | null; name?: string | null; avatar?: string | null; email?: string | null }) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const number = 10000000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 90000000);
    const r = await env.DB.prepare("INSERT OR IGNORE INTO profiles (id, user_number, username, display_name, avatar_url, email, role, status) VALUES (?, ?, ?, ?, ?, ?, 'USER', 'active')")
      .bind(id, number, d.username ?? null, d.name ?? null, d.avatar ?? null, d.email ?? null).run();
    if (r.meta.changes > 0) return;
    if (await env.DB.prepare('SELECT 1 FROM profiles WHERE id = ?').bind(id).first()) return; // already there
  }
  throw new ApiError(503, 'try_again');
}

const PUBLIC_PROFILE = 'id, user_number, username, display_name, avatar_url, bio, CASE WHEN hide_location = 1 THEN NULL ELSE country END AS country, verified_at IS NOT NULL AS verified, is_official, created_at';

/** Signed-in user, refused when the account is banned or deleted. */
const auth = async (c: { env: Env; req: { header: (n: string) => string | undefined }; set: (k: 'userId', v: string) => void }, next: () => Promise<void>) => {
  const userId = await verifyClerk(bearer(c.req.header('authorization')), c.env.CLERK_ISSUER, c.env.CLERK_AUTHORIZED_PARTIES);
  let p = await c.env.DB.prepare('SELECT status, deleted_at FROM profiles WHERE id = ?').bind(userId).first<{ status: string; deleted_at: string | null }>();
  // First call from a new Clerk user: create their profile (the Clerk webhook, when set up, does the same earlier).
  if (!p) { await createProfile(c.env, userId, {}); p = { status: 'active', deleted_at: null }; }
  if (p.deleted_at || p.status === 'banned') throw new ApiError(403, 'account_restricted');
  c.set('userId', userId);
  await next();
};

app.get('/health', async (c) => {
  const row = await c.env.DB.prepare("SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1").first<{ version: string }>();
  // Can sign-ins be checked? Clerk's public signing keys must load from the issuer (public data).
  let clerkKeys: number | null = null;
  try { const r = await fetch(`${c.env.CLERK_ISSUER.replace(/\/$/, '')}/.well-known/jwks.json`); if (r.ok) clerkKeys = ((await r.json()) as { keys?: unknown[] }).keys?.length ?? 0; } catch { /* reported as null */ }
  // Is DIDIT_API_KEY set to a real key? Uses the free /phone/validate/ endpoint (no SMS sent, no charge).
  let didit: 'ok' | 'not_configured' | 'unauthorized' | 'error' = 'not_configured';
  if (c.env.DIDIT_API_KEY) {
    try {
      const r = await fetch('https://verification.didit.me/v3/phone/validate/', {
        method: 'POST', headers: { 'x-api-key': c.env.DIDIT_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone_number: '+10000000000' }),
      });
      didit = r.status === 401 || r.status === 403 ? 'unauthorized' : r.ok ? 'ok' : 'error';
    } catch { didit = 'error'; }
  }
  // Is CLERK_SECRET_KEY set to a real key? GET /v1/users?limit=1 is read-only, no side effects.
  let clerkSecret: 'ok' | 'not_configured' | 'unauthorized' | 'error' = 'not_configured';
  if (c.env.CLERK_SECRET_KEY) {
    try {
      const r = await fetch('https://api.clerk.com/v1/users?limit=1', { headers: { Authorization: `Bearer ${c.env.CLERK_SECRET_KEY}` } });
      clerkSecret = r.status === 401 || r.status === 403 ? 'unauthorized' : r.ok ? 'ok' : 'error';
    } catch { clerkSecret = 'error'; }
  }
  return c.json({ ok: true, schema: row?.version ?? null, clerk_keys: clerkKeys, didit, clerk_secret: clerkSecret });
});

// ---------- public catalog ----------
app.get('/v1/public/live', async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT r.id, r.title, r.category, r.cover_url, r.viewer_count, r.mode, p.display_name AS host_name, p.user_number AS host_number
    FROM rooms r JOIN profiles p ON p.id = r.host_id WHERE r.status = 'live' ORDER BY r.viewer_count DESC LIMIT 100`).all();
  return c.json(results, 200, { 'Cache-Control': 'public, max-age=15' });
});
app.get('/v1/public/gifts', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT id, name, icon, image, coin_price, category, section, sort, regions FROM gift_catalog WHERE active = 1 ORDER BY sort').all();
  return c.json(results, 200, { 'Cache-Control': 'public, max-age=300' });
});
app.get('/v1/public/events', async (c) => {
  const { results } = await c.env.DB.prepare("SELECT id, title, description, kind, region, starts_at, ends_at FROM events WHERE status = 'scheduled' AND ends_at > strftime('%Y-%m-%dT%H:%M:%fZ','now') ORDER BY starts_at").all();
  return c.json(results, 200, { 'Cache-Control': 'public, max-age=300' });
});

// ---------- animation catalog (owner, 20 Dec 2026: the first thing the app actually calls on this
// Worker — see docs/CLOUDFLARE_MIGRATION.md. Clips themselves are put into R2 directly with
// `wrangler r2 object put`; there is no upload endpoint yet, so nothing here can write a clip. ----------
app.get('/v1/public/animations/:category', async (c) => {
  const category = animationSlug(c.req.param('category'), 'category');
  const list = await c.env.MEDIA.list({ prefix: `animations/${category}/` });
  const rows = list.objects
    .filter((o) => o.key.endsWith('.json'))
    .map((o) => ({ id: o.key.slice(`animations/${category}/`.length, -'.json'.length), etag: o.etag, uploaded: o.uploaded }));
  return c.json(rows, 200, { 'Cache-Control': 'public, max-age=30' });
});
app.get('/media/animations/:category/:id', async (c) => {
  const category = animationSlug(c.req.param('category'), 'category');
  const id = animationSlug(c.req.param('id'), 'id');
  const obj = await c.env.MEDIA.get(`animations/${category}/${id}.json`);
  if (!obj) throw new ApiError(404, 'not_found');
  // The app puts the object's own etag in the URL (?v=), so this response never goes stale under it.
  return new Response(obj.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=31536000, immutable' } });
});

app.get('/v1/profiles/:number', async (c) => {
  const n = Number(c.req.param('number'));
  if (!Number.isInteger(n) || n < 10000000 || n > 99999999) throw new ApiError(400, 'invalid_id');
  const p = await c.env.DB.prepare(`SELECT ${PUBLIC_PROFILE},
      (SELECT COUNT(*) FROM follows WHERE followee_id = profiles.id) AS followers,
      (SELECT COUNT(*) FROM follows WHERE follower_id = profiles.id) AS following
    FROM profiles WHERE user_number = ? AND deleted_at IS NULL AND status <> 'banned'`).bind(n).first();
  if (!p) throw new ApiError(404, 'user_not_found');
  return c.json(p);
});

// ---------- me ----------
app.get('/v1/me', auth, async (c) => {
  const p = await c.env.DB.prepare('SELECT * FROM profiles WHERE id = ?').bind(c.get('userId')).first();
  return c.json(p);
});

app.patch('/v1/me', auth, async (c) => {
  const patch = profilePatch(await c.req.json().catch(() => null));
  const cols = Object.keys(patch), vals = cols.map((k) => { const v = patch[k as keyof typeof patch]; return typeof v === 'boolean' ? (v ? 1 : 0) : Array.isArray(v) ? JSON.stringify(v) : v; });
  await c.env.DB.prepare(`UPDATE profiles SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...vals, c.get('userId')).run();
  return c.json(await c.env.DB.prepare('SELECT * FROM profiles WHERE id = ?').bind(c.get('userId')).first());
});

app.put('/v1/me/avatar', auth, async (c) => {
  const declared = Number(c.req.header('content-length') ?? 0);
  if (declared > MAX_IMAGE_BYTES) throw new ApiError(413, 'file_too_large', 'Images can be up to 5 MB');
  const bytes = await c.req.arrayBuffer();
  const key = uploadKey('avatars', c.get('userId'), c.req.header('content-type') ?? null, bytes.byteLength, crypto.randomUUID());
  await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: c.req.header('content-type')!, cacheControl: 'public, max-age=31536000, immutable' } });
  const url = `${c.env.MEDIA_PUBLIC_BASE.replace(/\/$/, '')}/${key}`;
  await c.env.DB.prepare('UPDATE profiles SET avatar_url = ? WHERE id = ?').bind(url, c.get('userId')).run();
  return c.json({ avatar_url: url });
});

app.post('/v1/me/photos', auth, async (c) => {
  const me = c.get('userId');
  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM profile_photos WHERE user_id = ?').bind(me).first<{ n: number }>();
  if ((count?.n ?? 0) >= 9) throw new ApiError(409, 'too_many_photos', 'You can have up to 9 photos');
  const bytes = await c.req.arrayBuffer();
  const key = uploadKey('photos', me, c.req.header('content-type') ?? null, bytes.byteLength, crypto.randomUUID());
  await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: c.req.header('content-type')!, cacheControl: 'public, max-age=31536000, immutable' } });
  const row = await c.env.DB.prepare('INSERT INTO profile_photos (user_id, r2_key, position) VALUES (?, ?, ?) RETURNING id, r2_key, position').bind(me, key, count?.n ?? 0).first();
  return c.json({ ...row, url: `${c.env.MEDIA_PUBLIC_BASE.replace(/\/$/, '')}/${key}` }, 201);
});

// ---------- follows and blocks ----------
async function target(env: Env, me: string, id: string) {
  if (id === me) throw new ApiError(400, 'not_yourself');
  const t = await env.DB.prepare("SELECT id FROM profiles WHERE id = ? AND deleted_at IS NULL AND status <> 'banned'").bind(id).first();
  if (!t) throw new ApiError(404, 'user_not_found');
}

app.post('/v1/follows/:id', auth, async (c) => {
  const me = c.get('userId'), id = c.req.param('id');
  await target(c.env, me, id);
  const blocked = await c.env.DB.prepare('SELECT 1 FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)').bind(me, id, id, me).first();
  if (blocked) throw new ApiError(403, 'blocked');
  const res = await c.env.DB.prepare('INSERT OR IGNORE INTO follows (follower_id, followee_id) VALUES (?, ?)').bind(me, id).run();
  if (res.meta.changes > 0) {
    await c.env.DB.prepare("INSERT INTO notifications (user_id, type, title, data) VALUES (?, 'follow', 'New follower', json_object('follower_id', ?))").bind(id, me).run();
  }
  return c.json({ following: true });
});
app.delete('/v1/follows/:id', auth, async (c) => {
  await c.env.DB.prepare('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?').bind(c.get('userId'), c.req.param('id')).run();
  return c.json({ following: false });
});

app.post('/v1/blocks/:id', auth, async (c) => {
  const me = c.get('userId'), id = c.req.param('id');
  await target(c.env, me, id);
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)').bind(me, id),
    c.env.DB.prepare('DELETE FROM follows WHERE (follower_id = ? AND followee_id = ?) OR (follower_id = ? AND followee_id = ?)').bind(me, id, id, me),
  ]);
  return c.json({ blocked: true });
});
app.delete('/v1/blocks/:id', auth, async (c) => {
  await c.env.DB.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').bind(c.get('userId'), c.req.param('id')).run();
  return c.json({ blocked: false });
});

// ---------- notifications ----------
app.get('/v1/notifications', auth, async (c) => {
  const before = Number(c.req.query('before') ?? 0) || Number.MAX_SAFE_INTEGER;
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 30) || 30, 1), 100);
  const { results } = await c.env.DB.prepare('SELECT id, type, title, body, data, read_at, created_at FROM notifications WHERE user_id = ? AND id < ? ORDER BY id DESC LIMIT ?')
    .bind(c.get('userId'), before, limit).all();
  return c.json(results);
});
app.post('/v1/notifications/read', auth, async (c) => {
  await c.env.DB.prepare("UPDATE notifications SET read_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id = ? AND read_at IS NULL").bind(c.get('userId')).run();
  return c.json({ ok: true });
});

// ---------- media (until media.zynalive.com points at the bucket) ----------
app.get('/media/*', async (c) => {
  const key = c.req.path.replace(/^\/media\//, '');
  if (!/^(avatars|photos)\/[A-Za-z0-9_-]{1,64}\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(key)) throw new ApiError(404, 'not_found');
  const obj = await c.env.MEDIA.get(key);
  if (!obj) throw new ApiError(404, 'not_found');
  return new Response(obj.body, { headers: { 'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable' } });
});

// ---------- phone sign-in (Didit phone verification + Clerk sign-in ticket) ----------
app.post('/v1/auth/phone/send', async (c) => {
  const { phone, channel } = await c.req.json().catch(() => ({})) as { phone?: unknown; channel?: unknown };
  return c.json(await sendPhoneCode(c.env, phone, channel));
});
app.post('/v1/auth/phone/verify', async (c) => {
  const { phone, code } = await c.req.json().catch(() => ({})) as { phone?: unknown; code?: unknown };
  return c.json(await verifyPhoneCode(c.env, phone, code));
});

// ---------- Clerk webhook: creates and updates profiles ----------
type ClerkUser = { id: string; username?: string | null; first_name?: string | null; last_name?: string | null; image_url?: string | null;
  primary_email_address_id?: string | null; email_addresses?: { id: string; email_address: string }[] };

app.post('/webhooks/clerk', async (c) => {
  const body = await c.req.text();
  const ok = await verifySvix(c.env.CLERK_WEBHOOK_SECRET ?? '', c.req.header('svix-id') ?? null, c.req.header('svix-timestamp') ?? null, c.req.header('svix-signature') ?? null, body);
  if (!ok) throw new ApiError(401, 'bad_signature');
  const evt = JSON.parse(body) as { type: string; data: ClerkUser };
  const u = evt.data;
  const email = u.email_addresses?.find((e) => e.id === u.primary_email_address_id)?.email_address ?? null;
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || u.username || null;
  if (evt.type === 'user.created') {
    await createProfile(c.env, u.id, { username: u.username ?? null, name, avatar: u.image_url ?? null, email });
  } else if (evt.type === 'user.updated') {
    await c.env.DB.prepare('UPDATE profiles SET email = ?, username = COALESCE(?, username) WHERE id = ?').bind(email, u.username ?? null, u.id).run();
  } else if (evt.type === 'user.deleted') {
    // Never hard-delete: mark the profile deleted; data removal follows the account-deletion policy.
    await c.env.DB.prepare("UPDATE profiles SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").bind(u.id).run();
  }
  return c.json({ ok: true });
});

export default app;
