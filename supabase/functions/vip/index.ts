// VIP membership (monthly, Stripe Billing). Two actions:
// - checkout: a hosted subscription Checkout for a tier at the owner's price (platform_settings.vip_plans);
// - portal: the Stripe Customer Portal (cancel, change card) for an existing member.
// The membership itself is written only by stripe-webhook from Stripe's own subscription events.
import { requireUser } from '../_shared/auth.ts';
import { handler, HttpError, json, readJson } from '../_shared/cors.ts';
import { rateLimit } from '../_shared/redis.ts';
import { getStripe, returnUrl } from '../_shared/stripe.ts';
import { adminClient } from '../_shared/supabase.ts';

const TIERS = { vip: 'SVIP', super: 'Super SVIP', diamond: 'Diamond SVIP' } as const;
type Tier = keyof typeof TIERS;

Deno.serve(
  handler(async (req) => {
    const { userId } = await requireUser(req);
    await rateLimit('vip', userId, 5, '1 m', { failClosed: true });
    const { action, tier, returnTo } = await readJson<{ action: 'checkout' | 'portal'; tier: Tier; returnTo: string }>(req);
    const db = adminClient();
    const stripe = getStripe();

    if (action === 'portal') {
      const { data } = await db.from('vip_memberships').select('stripe_customer_id').eq('user_id', userId).maybeSingle();
      const customer = (data as { stripe_customer_id?: string | null } | null)?.stripe_customer_id;
      if (!customer) throw new HttpError(404, 'not_a_member', 'You have no SVIP membership to manage.');
      const portal = await stripe.billingPortal.sessions.create({ customer, return_url: returnUrl('/checkout-return', returnTo, 'status=svip') });
      return json({ url: portal.url });
    }

    if (action !== 'checkout' || !tier || !(tier in TIERS)) throw new HttpError(400, 'invalid_request');
    const [{ data: plans }, { data: member }, { data: profile }] = await Promise.all([
      db.from('platform_settings').select('value').eq('key', 'vip_plans').maybeSingle(),
      db.from('vip_memberships').select('status,stripe_customer_id').eq('user_id', userId).maybeSingle(),
      db.from('profiles').select('email,status').eq('id', userId).maybeSingle(),
    ]);
    if ((profile as { status?: string } | null)?.status !== 'active') throw new HttpError(403, 'account_restricted');
    const value = (plans as { value?: Record<string, unknown> } | null)?.value ?? {};
    const price = Number(value[tier]);
    const currency = String(value.currency ?? 'pkr');
    if (!Number.isInteger(price) || price <= 0) throw new HttpError(409, 'vip_not_on_sale', 'SVIP is coming soon.');
    const m = member as { status?: string; stripe_customer_id?: string | null } | null;
    // One membership at a time; changing tier is done in the portal.
    if (m && (m.status === 'active' || m.status === 'past_due')) throw new HttpError(409, 'already_member', 'You already have SVIP. Manage it to change tier.');

    const email = (profile as { email?: string | null } | null)?.email ?? undefined;
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{
        quantity: 1,
        price_data: { currency, unit_amount: price, recurring: { interval: 'month' }, product_data: { name: `Zynalive ${TIERS[tier]}` } },
      }],
      client_reference_id: userId,
      ...(m?.stripe_customer_id ? { customer: m.stripe_customer_id } : email ? { customer_email: email } : {}),
      // Our server sets these; Stripe returns them on every subscription event (signed).
      subscription_data: { metadata: { user_id: userId, tier } },
      metadata: { user_id: userId, tier, kind: 'vip' },
      success_url: returnUrl('/checkout-return', returnTo, 'status=svip'),
      cancel_url: returnUrl('/checkout-return', returnTo, 'status=cancelled'),
    });
    if (!session.url) throw new Error('no checkout url');
    return json({ url: session.url });
  }),
);
