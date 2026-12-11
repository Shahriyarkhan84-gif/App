// Setup check: which Edge Function secrets are set — names and yes/no only, never values.
// GET /functions/v1/config-status. Lets the owner (or Claude) confirm configuration without
// opening the dashboard. Public on purpose: it reveals nothing but whether a feature is configured.
import { corsHeaders } from '../_shared/cors.ts';

const NEEDED: Record<string, string[]> = {
  checkout: ['CLERK_ISSUER', 'STRIPE_SECRET_KEY', 'SITE_URL', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
  stripe_webhook: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'],
  own_payment_page: ['STRIPE_PUBLISHABLE_KEY'],
  live_video: ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'],
  clerk_webhook: ['CLERK_WEBHOOK_SECRET'],
  delete_account: ['CLERK_SECRET_KEY'],
  host_application: ['DIDIT_API_KEY'],
  smart_search: ['PINECONE_API_KEY'],
  // Optional: without Upstash, limits use the Postgres counter (internal_rate_limit).
  rate_limits_upstash: ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'],
  cnic_duplicate_check: ['CNIC_HASH_KEY'],
  emails: ['RESEND_API_KEY'],
  // Health check alerts and weekly report (ALERT_WEBHOOK_URL for WhatsApp/Slack via n8n is optional).
  health_alerts: ['OWNER_EMAIL', 'RESEND_API_KEY'],
  // Cloudflare R2 media storage (bucket zynalive-media). Keys from R2 → Manage API tokens.
  r2_storage: ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'],
  // Cloudflare D1 public cache (zynalive-cache), filled every minute by edge-cache-sync. Token needs D1 Edit.
  d1_cache: ['CLOUDFLARE_API_TOKEN', 'R2_ACCOUNT_ID'],
};

Deno.serve((req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const has = (n: string) => !!Deno.env.get(n);
  const features = Object.fromEntries(
    Object.entries(NEEDED).map(([feature, names]) => [feature, { ready: names.every(has), missing: names.filter((n) => !has(n)) }]),
  );
  // Mode of the Stripe key (test or live), from its public prefix only.
  const stripeKey = Deno.env.get('STRIPE_SECRET_KEY') ?? '';
  const stripe_mode = stripeKey.startsWith('sk_live_') || stripeKey.startsWith('rk_live_') ? 'live'
    : stripeKey.startsWith('sk_test_') || stripeKey.startsWith('rk_test_') ? 'test' : stripeKey ? 'unknown' : 'missing';
  const site = Deno.env.get('SITE_URL') ?? null;
  return new Response(JSON.stringify({ features, stripe_mode, site_url: site }, null, 2), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
});
