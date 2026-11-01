// deno test --allow-read supabase/functions/_shared/didit_test.ts
// Vectors made with an independent Python implementation of Didit's documented algorithms
// (X-Signature-V2: canonical JSON; X-Signature: raw bytes; X-Signature-Simple: ts:session:status:type).
import { canonicalJson, verifyWebhook } from './didit.ts';

const SECRET = 'whsec_test_secret';
const NOW = 1790270000;
type Vector = { raw: string; pretty: string; canonical_v2: string; signature: string; signature_v2: string; simple: string };
const VECTORS: Vector[] = JSON.parse(await Deno.readTextFile(new URL('./didit_vectors.json', import.meta.url)));

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

Deno.test('canonical JSON matches Python json.dumps(sort_keys, ensure_ascii=False, compact)', () => {
  for (const v of VECTORS) assert(canonicalJson(JSON.parse(v.pretty)) === v.canonical_v2, `canonical mismatch for ${v.raw}`);
});

Deno.test('accepts X-Signature-V2 even when the body was re-encoded', async () => {
  for (const v of VECTORS) {
    const r = await verifyWebhook(new Headers({ 'x-signature-v2': v.signature_v2 }), v.pretty, SECRET, NOW);
    assert(r?.method === 'v2', 'V2 rejected');
  }
});

Deno.test('accepts X-Signature over the exact raw bytes, and Simple as a last resort', async () => {
  for (const v of VECTORS) {
    assert((await verifyWebhook(new Headers({ 'x-signature': v.signature }), v.raw, SECRET, NOW))?.method === 'raw', 'raw rejected');
    assert((await verifyWebhook(new Headers({ 'x-signature-simple': v.simple }), v.raw, SECRET, NOW))?.method === 'simple', 'simple rejected');
  }
});

Deno.test('X-Signature fails on re-encoded bytes (that is what V2 is for)', async () => {
  const v = VECTORS[1];
  assert(!(await verifyWebhook(new Headers({ 'x-signature': v.signature }), v.pretty, SECRET, NOW)), 'raw accepted re-encoded bytes');
});

Deno.test('accepts the previous secret during rotation', async () => {
  const v = VECTORS[0];
  const h = new Headers({ 'x-signature-v2': 'f'.repeat(64), 'x-signature-v2-previous': v.signature_v2 });
  assert((await verifyWebhook(h, v.raw, SECRET, NOW))?.method === 'v2', 'rotated secret rejected');
});

Deno.test('rejects tampering, the wrong secret, unsigned and malformed bodies', async () => {
  const v = VECTORS[0];
  const h = new Headers({ 'x-signature-v2': v.signature_v2, 'x-signature': v.signature });
  assert(!(await verifyWebhook(h, v.raw.replace('Approved', 'Declined'), SECRET, NOW)), 'tampered body accepted');
  assert(!(await verifyWebhook(h, v.raw, 'other', NOW)), 'wrong secret accepted');
  assert(!(await verifyWebhook(new Headers(), v.raw, SECRET, NOW)), 'unsigned accepted');
  assert(!(await verifyWebhook(h, 'not json', SECRET, NOW)), 'malformed accepted');
});

Deno.test('freshness comes from the signed body timestamp, not X-Timestamp', async () => {
  const v = VECTORS[0];
  const h = new Headers({ 'x-signature-v2': v.signature_v2, 'x-timestamp': String(NOW + 3600) });
  assert(await verifyWebhook(h, v.raw, SECRET, NOW + 299), 'fresh body rejected');
  // A replay an hour later with a refreshed X-Timestamp header is still stale by the signed body.
  assert(!(await verifyWebhook(h, v.raw, SECRET, NOW + 3600)), 'replay with refreshed X-Timestamp accepted');
  assert(!(await verifyWebhook(new Headers({ 'x-signature-v2': v.signature_v2 }), v.raw, SECRET, NOW - 301)), 'future-dated accepted');
});
