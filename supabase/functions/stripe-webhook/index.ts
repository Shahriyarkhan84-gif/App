// Stripe webhook: the main path that credits coins (payments-reconcile is the safety net and
// applies the same rules from Stripe's own data). Signature-verified, replay-protected
// (processed_webhook_events) and backed by idempotent RPCs.
// Subscribe to: checkout.session.completed, checkout.session.async_payment_succeeded,
// checkout.session.async_payment_failed, checkout.session.expired,
// charge.refunded, charge.dispute.created, charge.dispute.closed,
// customer.subscription.created, customer.subscription.updated, customer.subscription.deleted (VIP)
import type Stripe from 'npm:stripe@18';

import { json, requireEnv } from '../_shared/cors.ts';
import { screenTransaction } from '../_shared/didit.ts';
import { sessionOutcome } from '../_shared/payments.ts';
import { cryptoProvider, getStripe } from '../_shared/stripe.ts';
import { adminClient, alreadyProcessed, markEventProcessed } from '../_shared/supabase.ts';

Deno.serve(async (req) => {
  const stripe = getStripe();
  const body = await req.text();

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      body,
      req.headers.get('Stripe-Signature') ?? '',
      requireEnv('STRIPE_WEBHOOK_SECRET'),
      undefined,
      cryptoProvider,
    );
  } catch {
    return json({ error: { code: 'invalid_signature', message: 'Invalid signature' } }, 400);
  }

  if (await alreadyProcessed('stripe', event.id)) return json({ duplicate: true });

  try {
    await handle(event);
  } catch (err) {
    console.error('stripe webhook failed', event.type, err);
    return json({ error: { code: 'internal', message: 'Handler failed' } }, 500); // Stripe retries
  }

  await markEventProcessed('stripe', event.id);
  return json({ received: true });
});

const intentId = (pi: string | Stripe.PaymentIntent | null) => (typeof pi === 'string' ? pi : pi?.id ?? null);

async function rpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await adminClient().rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  console.log(name, JSON.stringify(data));
}

/**
 * coins-checkout saves the session id on the payment right after Stripe makes the page; if that
 * save failed, the payment would never be found. The payment id is also in the session's metadata
 * (set by our server, delivered in Stripe's signed event), so link them here; a no-op when linked.
 */
async function attachRef(session: Stripe.Checkout.Session) {
  const paymentId = session.metadata?.payment_id;
  if (paymentId) await rpc('internal_attach_payment_ref', { p_payment_id: paymentId, p_provider_ref: session.id });
}

/**
 * Transaction monitoring, after the fact (owner, 27 Dec 2026): the coins are already credited by
 * the time Stripe's webhook fires, so this never blocks a purchase -- it only feeds the
 * didit-webhook's flag-for-review path if Didit's async decision comes back DECLINED/IN_REVIEW.
 */
async function screenCoinPurchase(providerRef: string) {
  const db = adminClient();
  const { data: payment } = await db.from('payments').select('id, user_id, amount_minor, currency').eq('provider_ref', providerRef).maybeSingle();
  if (!payment) return;
  const { data: profile } = await db.from('profiles').select('display_name, username').eq('id', payment.user_id).maybeSingle();
  await screenTransaction({
    transactionId: payment.id,
    category: 'finance',
    direction: 'inbound',
    amount: payment.amount_minor / 100,
    currency: payment.currency,
    vendorData: payment.user_id,
    fullName: profile?.display_name || profile?.username || payment.user_id,
  });
  await db.from('didit_transactions').upsert({ txn_id: payment.id, kind: 'coin_purchase', user_id: payment.user_id }, { onConflict: 'txn_id', ignoreDuplicates: true });
}

/** Refunds and disputes touch coins only for coin payments (a VIP invoice has no payments row). */
async function isCoinPayment(intent: string | null) {
  if (!intent) return false;
  const { count } = await adminClient().from('payments').select('id', { count: 'exact', head: true }).eq('provider_payment_ref', intent);
  return (count ?? 0) > 0;
}

/** VIP: mirror a subscription (user and tier from metadata our server set) onto vip_memberships. */
async function syncVip(sub: Stripe.Subscription) {
  const user = sub.metadata?.user_id;
  const tier = sub.metadata?.tier;
  if (!user || !tier) return; // not a Zynalive VIP subscription
  const status = sub.status === 'active' || sub.status === 'trialing' ? 'active'
    : sub.status === 'past_due' || sub.status === 'unpaid' ? 'past_due'
    : sub.status === 'incomplete' ? 'incomplete' : 'canceled';
  // The period end moved onto subscription items in newer API versions.
  const end = (sub.items?.data?.[0] as { current_period_end?: number } | undefined)?.current_period_end
    ?? (sub as unknown as { current_period_end?: number }).current_period_end ?? null;
  await rpc('internal_set_vip', {
    p_user: user, p_tier: tier, p_status: status,
    p_period_end: end ? new Date(end * 1000).toISOString() : null,
    p_customer: typeof sub.customer === 'string' ? sub.customer : sub.customer?.id ?? null,
    p_subscription: sub.id,
  });
}

async function handle(event: Stripe.Event) {
  switch (event.type) {
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      await syncVip(event.data.object);
      break;
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const session = event.data.object;
      if (sessionOutcome(session) !== 'credit') return; // same rule as payments-reconcile
      await attachRef(session);
      await rpc('internal_credit_payment', {
        p_provider_ref: session.id,
        p_payment_intent: intentId(session.payment_intent),
        p_amount_minor: session.amount_total,
        p_currency: session.currency,
      });
      // Monitoring, after the money already moved: a Didit hang or error here must never turn into
      // a 500 that makes Stripe re-send an event whose credit already landed (it would just re-run
      // idempotently, but needlessly, until this call happens to succeed).
      await screenCoinPurchase(session.id).catch((e) => console.error('screenCoinPurchase failed', e instanceof Error ? e.message : String(e)));
      break;
    }
    case 'checkout.session.expired':
    case 'checkout.session.async_payment_failed': {
      // Never paid: close the pending payment row (a paid one is left alone).
      const session = event.data.object;
      if (session.mode !== 'payment') return;
      await attachRef(session);
      await rpc('internal_fail_payment', { p_provider_ref: session.id });
      break;
    }
    case 'charge.refunded': {
      const charge = event.data.object;
      if (!charge.refunded) return; // partial refunds are handled manually
      if (!(await isCoinPayment(intentId(charge.payment_intent)))) return; // VIP: the subscription events cover it
      await rpc('internal_refund_payment', { p_payment_intent: intentId(charge.payment_intent) });
      break;
    }
    case 'charge.dispute.created':
      if (!(await isCoinPayment(intentId(event.data.object.payment_intent)))) return;
      await rpc('internal_dispute_payment', { p_payment_intent: intentId(event.data.object.payment_intent), p_stage: 'opened' });
      break;
    case 'charge.dispute.closed': {
      const dispute = event.data.object;
      // An inquiry that closes without a chargeback (warning_closed / prevented) releases the wallet like a win.
      const stage = dispute.status === 'won' || dispute.status === 'lost' ? dispute.status
        : dispute.status === 'warning_closed' || (dispute.status as string) === 'prevented' ? 'closed' : null; // 'prevented' is newer than stripe@18's types
      if (!stage) return;
      if (!(await isCoinPayment(intentId(dispute.payment_intent)))) return;
      await rpc('internal_dispute_payment', { p_payment_intent: intentId(dispute.payment_intent), p_stage: stage });
      break;
    }
  }
}
