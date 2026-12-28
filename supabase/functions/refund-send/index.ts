// Admin console → Refunds → Approve (card payments). Sends the money back through Stripe FIRST, then
// takes the coins back and closes the request (owner, 12 Dec 2026: an approved refund must really
// return the money). Who may approve is checked with the caller's own sign-in (is_owner, not just
// any admin -- owner's bug list, 28 Dec 2026, item 1); Stripe's refund uses the key
// refund:<payment id>, so a retry never refunds twice. Store purchases are refunded in the store
// instead (refund_in_store).
import { createClient } from 'npm:@supabase/supabase-js@2';

import { requireUser } from '../_shared/auth.ts';
import { handler, HttpError, json, readJson, requireEnv, rpcError } from '../_shared/cors.ts';
import { rateLimit } from '../_shared/redis.ts';
import { getStripe } from '../_shared/stripe.ts';
import { adminClient } from '../_shared/supabase.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KNOWN = new Set(['not_found', 'refund_in_store', 'payment_not_refundable']);

Deno.serve(
  handler(async (req) => {
    const { userId } = await requireUser(req);
    await rateLimit('refund-send', userId, 30, '1 h');
    const { request_id: requestId } = await readJson<{ request_id: string }>(req);
    if (typeof requestId !== 'string' || !UUID.test(requestId)) throw new HttpError(400, 'invalid_request');

    // The caller's own token: row-level rules and staff two-step apply.
    const asCaller = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_ANON_KEY'), {
      auth: { persistSession: false },
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: isOwner, error: ownerError } = await asCaller.rpc('is_owner');
    if (ownerError) rpcError(ownerError);
    if (isOwner !== true) throw new HttpError(403, 'forbidden');

    const db = adminClient();
    const { data: target, error: targetError } = await db.rpc('internal_refund_target', { p_request: requestId });
    if (targetError) {
      if (KNOWN.has(targetError.message)) throw new HttpError(targetError.message === 'not_found' ? 404 : 409, targetError.message);
      rpcError(targetError);
    }
    const t = target as { payment_id: string; payment_intent: string };

    try {
      await getStripe().refunds.create(
        { payment_intent: t.payment_intent, metadata: { refund_request: requestId } },
        { idempotencyKey: `refund:${t.payment_id}` },
      );
    } catch (err) {
      const code = (err as { code?: string }).code;
      // Already refunded in Stripe (by hand, or an earlier try): go on and close the request.
      if (code !== 'charge_already_refunded') {
        console.error('stripe refund failed', t.payment_id, code, (err as Error).message);
        throw new HttpError(502, 'refund_failed', 'Stripe could not refund this payment. Nothing was changed.');
      }
    }

    const { data, error } = await db.rpc('internal_complete_refund_request', { p_request: requestId, p_admin: userId });
    if (error) rpcError(error);
    return json({ ok: true, request: data });
  }),
);
