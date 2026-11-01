// Didit webhook (https://docs.didit.me/integration/webhooks) → host verification status.
//
// 1. Reads the raw body; nothing is parsed before the signature check.
// 2. Verifies X-Signature-V2 (canonical JSON), else X-Signature (raw bytes), else the deprecated
//    X-Signature-Simple: HMAC-SHA256, constant-time, current and rotated (-Previous) secrets.
// 3. Freshness from the SIGNED body `timestamp` (5 minutes), never the unsigned X-Timestamp header.
// 4. Dispatches on webhook_type. Session events re-read the decision from Didit's API (the server of
//    record), so neither a Simple-only signature nor out-of-order delivery can apply a stale result.
// 5. Dedupes atomically on event_id (fallback session_id:status:webhook_type) in a durable table; a
//    failed event is released and answered 500 so Didit retries (≈1 min, then ≈4 min).
import { json, requireEnv } from '../_shared/cors.ts';
import { getDecisionSummary, verifyWebhook } from '../_shared/didit.ts';
import { adminClient, claimEvent, releaseEvent } from '../_shared/supabase.ts';

const SESSION_EVENTS = new Set(['status.updated', 'data.updated']);
// Delivered if subscribed, acknowledged and ignored: Zynalive uses KYC sessions only for now.
const IGNORED_EVENTS = new Set([
  'user.status.updated', 'user.data.updated', 'business.status.updated', 'business.data.updated',
  'activity.created', 'transaction.created', 'transaction.status.updated',
]);

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: { code: 'method_not_allowed', message: 'Use POST' } }, 405);
  const raw = await req.text();
  const verified = await verifyWebhook(req.headers, raw, requireEnv('DIDIT_WEBHOOK_SECRET'));
  if (!verified) {
    // Enough to debug a signature mismatch without logging identity data from the body.
    const present = ['x-signature-v2', 'x-signature', 'x-signature-simple'].filter((h) => req.headers.has(h));
    console.warn('didit: rejected webhook', JSON.stringify({ bytes: raw.length, headers: present, x_timestamp: req.headers.get('x-timestamp') }));
    return json({ error: { code: 'invalid_signature', message: 'Invalid or stale signature' } }, 401);
  }
  const { body: event, method } = verified;
  const type = event.webhook_type;
  const eventKey = event.event_id ?? `${event.session_id ?? event.transaction_id ?? ''}:${event.status ?? ''}:${type}`;

  if (!SESSION_EVENTS.has(type)) {
    if (!IGNORED_EVENTS.has(type)) console.log('didit: unknown webhook_type', type);
    return json({ ignored: true, webhook_type: type });
  }
  if (!event.session_id) return json({ ignored: true, reason: 'no_session' });

  const db = adminClient();
  const { data: known } = await db.from('host_verifications').select('id').eq('session_id', event.session_id).maybeSingle();
  if (!known) return json({ ignored: true, reason: 'unknown_session' }); // a session another app created

  if (!(await claimEvent('didit', eventKey))) return json({ duplicate: true });
  try {
    // Re-read the authoritative, current decision; the webhook body is only the trigger.
    const decision = await getDecisionSummary(event.session_id);
    const { data, error } = await db.rpc('internal_apply_host_verification', {
      p_session_id: event.session_id,
      p_provider_status: decision.status,
      p_summary: decision.summary,
    });
    if (error) throw error;
    console.log('didit', type, method, event.session_id, JSON.stringify(data));
  } catch (err) {
    await releaseEvent('didit', eventKey);
    console.error('didit webhook failed', err);
    return json({ error: { code: 'internal', message: 'Handler failed' } }, 500); // Didit retries
  }
  return json({ ok: true });
});
