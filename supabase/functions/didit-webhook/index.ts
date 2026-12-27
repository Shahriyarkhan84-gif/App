// Didit webhook (https://docs.didit.me/integration/webhooks) → host/agency verification status
// and transaction screening outcomes.
//
// 1. Reads the raw body; nothing is parsed before the signature check.
// 2. Verifies X-Signature-V2 (canonical JSON), else X-Signature (raw bytes), else the deprecated
//    X-Signature-Simple: HMAC-SHA256, constant-time, current and rotated (-Previous) secrets.
// 3. Freshness from the SIGNED body `timestamp` (5 minutes), never the unsigned X-Timestamp header.
// 4. Dispatches on webhook_type. Session events re-read the decision from Didit's API (the server of
//    record), so neither a Simple-only signature nor out-of-order delivery can apply a stale result.
// 5. Dedupes atomically on event_id (fallback session_id:status:webhook_type, or txn_id:status for
//    transactions) in a durable table; a failed event is released and answered 500 so Didit retries.
import { json, requireEnv } from '../_shared/cors.ts';
import { getDecisionSummary, verifyWebhook } from '../_shared/didit.ts';
import { adminClient, claimEvent, releaseEvent } from '../_shared/supabase.ts';

const SESSION_EVENTS = new Set(['status.updated', 'data.updated']);
const BUSINESS_EVENTS = new Set(['business.status.updated', 'business.data.updated']);
const TRANSACTION_EVENTS = new Set(['transaction.created', 'transaction.status.updated']);
// Delivered if subscribed, acknowledged and ignored: Zynalive doesn't use these (yet).
const IGNORED_EVENTS = new Set(['user.status.updated', 'user.data.updated', 'activity.created']);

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
  const db = adminClient();

  if (TRANSACTION_EVENTS.has(type)) return handleTransaction(db, event, method);
  if (!SESSION_EVENTS.has(type) && !BUSINESS_EVENTS.has(type)) {
    if (!IGNORED_EVENTS.has(type)) console.log('didit: unknown webhook_type', type);
    return json({ ignored: true, webhook_type: type });
  }
  if (!event.session_id) return json({ ignored: true, reason: 'no_session' });

  const eventKey = event.event_id ?? `${event.session_id}:${event.status ?? ''}:${type}`;
  const table = BUSINESS_EVENTS.has(type) ? 'agency_verifications' : 'host_verifications';
  const applyRpc = BUSINESS_EVENTS.has(type) ? 'internal_apply_agency_verification' : 'internal_apply_host_verification';

  const { data: known } = await db.from(table).select('id').eq('session_id', event.session_id).maybeSingle();
  if (!known) return json({ ignored: true, reason: 'unknown_session' }); // a session another app created

  if (!(await claimEvent('didit', eventKey))) return json({ duplicate: true });
  try {
    // Re-read the authoritative, current decision; the webhook body is only the trigger.
    const decision = await getDecisionSummary(event.session_id);
    const { data, error } = await db.rpc(applyRpc, {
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

type TxnWebhook = { webhook_type: string; event_id?: string; txn_id?: string; transaction_id?: string; status?: string; score?: number; severity?: string };

/**
 * A DECLINED or IN_REVIEW outcome never undoes money already moved (a coin purchase is already
 * captured by Stripe, a payout was never sent in the first place by payouts-send's own check) --
 * it proposes an ai_actions review row for staff, same as the AI moderation worker does.
 */
async function handleTransaction(db: ReturnType<typeof adminClient>, event: TxnWebhook, method: string) {
  const txnId = event.txn_id;
  if (!txnId) return json({ ignored: true, reason: 'no_txn_id' });
  const eventKey = event.event_id ?? `${txnId}:${event.status ?? ''}:${event.webhook_type}`;
  if (!(await claimEvent('didit', eventKey))) return json({ duplicate: true });

  try {
    const { data: known } = await db.from('didit_transactions').select('kind, user_id').eq('txn_id', txnId).maybeSingle();
    if (!known) { console.log('didit: transaction webhook for unknown txn_id', txnId); return json({ ignored: true, reason: 'unknown_txn' }); }

    if ((event.status === 'DECLINED' || event.status === 'IN_REVIEW') && known.user_id) {
      await db.from('ai_actions').insert({
        agent: 'didit',
        action_type: 'account_review',
        target_user_id: known.user_id,
        rationale: `Didit transaction monitoring flagged a ${known.kind} as ${event.status} (score ${event.score ?? 'n/a'}, severity ${event.severity ?? 'n/a'}).`,
        confidence: null,
        params: { txn_id: txnId, kind: known.kind, status: event.status, score: event.score, severity: event.severity },
      });
    }
    console.log('didit', event.webhook_type, method, txnId, event.status);
  } catch (err) {
    await releaseEvent('didit', eventKey);
    console.error('didit transaction webhook failed', err);
    return json({ error: { code: 'internal', message: 'Handler failed' } }, 500);
  }
  return json({ ok: true });
}
