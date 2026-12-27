// Sends automatic host payouts. Woken by the database (pg_net, x-payout-secret header) when a
// withdrawal is approved automatically or retried by the owner, and by a host's Earnings screen
// (their own payouts only) as the safety net. The request carries no payout data: what to pay
// comes from internal_claim_payouts(), and each result is recorded with internal_payout_result().
import { requireUser } from '../_shared/auth.ts';
import { handler, HttpError, json } from '../_shared/cors.ts';
import { screenTransaction } from '../_shared/didit.ts';
import { payoutProvider, sendPayout } from '../_shared/payouts.ts';
import { rateLimit } from '../_shared/redis.ts';
import { adminClient } from '../_shared/supabase.ts';

Deno.serve(
  handler(async (req) => {
    const secret = req.headers.get('x-payout-secret');
    let host: string | null = null;
    if (!secret) {
      host = (await requireUser(req)).userId;
      await rateLimit('payouts-send', host, 3, '1 m', { failClosed: true });
    }

    const provider = payoutProvider();
    const db = adminClient();
    // Small batches: each provider call can take seconds, and the function has a time limit.
    const { data, error } = await db.rpc('internal_claim_payouts', { p_secret: secret, p_host: host, p_limit: 5 });
    if (error) throw new HttpError(error.message === 'forbidden' ? 403 : 500, error.message === 'forbidden' ? 'forbidden' : 'payout_queue_failed');

    let sent = 0, failed = 0;
    for (const w of data ?? []) {
      // Screen before sending -- Didit transaction monitoring (owner, 27 Dec 2026). A txn_id
      // already screened (a retried withdrawal) is a no-op on Didit's side; recorded here so the
      // webhook can map it back to this host if the async decision changes to DECLINED/IN_REVIEW.
      const { data: profile } = await db.from('profiles').select('display_name, username').eq('id', w.host_id).maybeSingle();
      const screen = await screenTransaction({
        transactionId: w.id,
        category: 'finance',
        direction: 'outbound',
        amount: w.amount_minor / 100,
        currency: w.currency,
        vendorData: w.host_id,
        fullName: profile?.display_name || profile?.username || w.host_id,
      });
      await db.from('didit_transactions').upsert({ txn_id: w.id, kind: 'withdrawal', user_id: w.host_id }, { onConflict: 'txn_id', ignoreDuplicates: true });

      if (screen && (screen.status === 'DECLINED' || screen.status === 'IN_REVIEW')) {
        await db.rpc('internal_payout_result', { p_id: w.id, p_ok: false, p_ref: null, p_error: `didit_${screen.status.toLowerCase()}`, p_retry: false });
        failed++;
        continue;
      }

      // Turned on without a connected provider: nothing is sent; each payout goes to the owner.
      const outcome = provider ? await sendPayout(provider, w) : { ok: false as const, retry: false, error: 'payout_provider_not_connected' };
      const { error: saveError } = await db.rpc('internal_payout_result', {
        p_id: w.id,
        p_ok: outcome.ok,
        p_ref: outcome.ok ? outcome.ref : null,
        p_error: outcome.ok ? null : outcome.error,
        p_retry: outcome.ok ? false : outcome.retry,
      });
      // Left in 'sending': taken again after 15 minutes with the same id, so never paid twice.
      if (saveError) console.error('payout result not saved', w.id, saveError.message);
      if (outcome.ok) sent++; else failed++;
    }
    return json({ sent, failed });
  }),
);
