// Health check, every 5 minutes from pg_cron (owner, 10 Dec 2026: "AI self-healing & monitoring
// layer", safe parts). POST /functions/v1/health-check with header x-health-key (Vault secret
// `health_check_key`); `?report=weekly` sends the weekly report instead.
//
// Checks: api (database), login (Clerk), live (LiveKit), wallet, chat, storage, payments (Stripe),
// security (internal_security_audit: row security, functions open to signed-out users, public storage).
// Safe fixes, done automatically:
//   - pending card payments older than 15 min: ask Stripe and apply what Stripe says, through the
//     same internal_credit_payment / internal_fail_payment as the webhook (coins only for paid);
//   - rooms the database shows live but LiveKit already closed: end them as LiveKit's own
//     "room finished" event would have.
// Anything riskier (database growth, payments Stripe can't settle) becomes an ai_actions proposal
// for the owner; nothing is deleted, scaled or changed in money beyond the above.
// Alerts: email to OWNER_EMAIL (Resend) and, if ALERT_WEBHOOK_URL is set, a JSON POST there
// (an n8n webhook can forward it to WhatsApp or Slack).
import { requireEnv, json } from '../_shared/cors.ts';
import { sendEmail } from '../_shared/email.ts';
import { alertHtml, type Check, type Fixes, shouldAlert, staleRooms, summarize, weeklyStats } from '../_shared/health.ts';
import { fetchWithTimeout } from '../_shared/http.ts';
import { roomService } from '../_shared/livekit_enforce.ts';
import { sessionOutcome } from '../_shared/payments.ts';
import { getStripe } from '../_shared/stripe.ts';
import { adminClient } from '../_shared/supabase.ts';

type Db = ReturnType<typeof adminClient>;

async function timed(name: string, fn: () => Promise<string | void>): Promise<Check> {
  const t = Date.now();
  try {
    const detail = await Promise.race([fn(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timed out after 10 s')), 10_000))]);
    return { name, ok: true, ms: Date.now() - t, detail: detail || undefined };
  } catch (e) {
    return { name, ok: false, ms: Date.now() - t, detail: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

async function notify(subject: string, html: string, payload: unknown) {
  const owner = Deno.env.get('OWNER_EMAIL');
  if (owner) await sendEmail({ to: owner, subject, html });
  const hook = Deno.env.get('ALERT_WEBHOOK_URL');
  if (hook) await fetchWithTimeout(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }).catch((e) => console.error('alert webhook failed', e));
}

async function propose(db: Db, kind: string, rationale: string, params: Record<string, unknown>) {
  // One open proposal per kind: don't file the same thing every 5 minutes.
  const { data } = await db.from('ai_actions').select('id').eq('agent', 'ops').eq('status', 'proposed').contains('params', { kind }).limit(1);
  if (data?.length) return 0;
  const { error } = await db.from('ai_actions').insert({ agent: 'ops', action_type: 'note', rationale, params: { kind, ...params } });
  if (error) console.error('proposal failed', error.message);
  return error ? 0 : 1;
}

async function runChecks(db: Db) {
  const fixes: Fixes = { paymentsCredited: 0, paymentsFailed: 0, staleRoomsEnded: 0, proposals: 0 };
  let livekitRooms: string[] | null = null;
  const checks = await Promise.all([
    timed('api', async () => { const { error } = await db.from('platform_settings').select('key').limit(1); if (error) throw error; }),
    timed('login', async () => {
      const r = await fetchWithTimeout(`${requireEnv('CLERK_ISSUER').replace(/\/$/, '')}/.well-known/jwks.json`);
      if (!r.ok) throw new Error(`Clerk keys answered ${r.status}`);
    }),
    timed('live', async () => { const rooms = await roomService().listRooms(); livekitRooms = rooms.map((r) => r.name); return `${rooms.length} LiveKit rooms`; }),
    timed('wallet', async () => { const { data, error } = await db.rpc('internal_health_snapshot'); if (error) throw error; return `${(data as { stuck_payments: number }).stuck_payments} stuck payments`; }),
    timed('chat', async () => { const { error } = await db.from('direct_messages').select('id', { head: true, count: 'estimated' }).limit(1); if (error) throw error; }),
    timed('storage', async () => { const { error } = await db.storage.listBuckets(); if (error) throw error; }),
    timed('payments', async () => { await getStripe().checkout.sessions.list({ limit: 1 }); }),
    // Security audit: no public table without row security, no unexpected function open to signed-out
    // users, no unexpected public storage (owner, 10 Dec 2026: "Security audits").
    timed('security', async () => {
      const { data, error } = await db.rpc('internal_security_audit');
      if (error) throw error;
      const found = Object.entries((data ?? {}) as Record<string, string[]>).filter(([, v]) => v.length).map(([k, v]) => `${k}: ${v.join(', ')}`);
      if (found.length) throw new Error(found.join(' · '));
    }),
  ]);

  // Fix 1: pending card payments Stripe has already decided.
  if (checks.find((c) => c.name === 'payments')?.ok) {
    const { data: pending } = await db.from('payments').select('provider_ref')
      .eq('provider', 'stripe').eq('status', 'pending').not('provider_ref', 'is', null)
      .lt('created_at', new Date(Date.now() - 15 * 60_000).toISOString()).order('created_at').limit(10);
    const stripe = getStripe();
    for (const { provider_ref } of pending ?? []) {
      try {
        const session = await stripe.checkout.sessions.retrieve(provider_ref as string);
        const outcome = sessionOutcome(session);
        if (outcome === 'credit') {
          const { data } = await db.rpc('internal_credit_payment', {
            p_provider_ref: session.id,
            p_payment_intent: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null,
            p_amount_minor: session.amount_total, p_currency: session.currency,
          });
          if ((data as { credited?: boolean })?.credited) fixes.paymentsCredited++;
        } else if (outcome === 'fail') {
          const { data } = await db.rpc('internal_fail_payment', { p_provider_ref: session.id });
          if ((data as { changed?: boolean })?.changed) fixes.paymentsFailed++;
        }
      } catch (e) { console.error('reconcile failed', provider_ref, e); }
    }
    const { count } = await db.from('payments').select('id', { head: true, count: 'exact' }).eq('provider', 'stripe').eq('status', 'pending')
      .lt('created_at', new Date(Date.now() - 2 * 3600_000).toISOString());
    if ((count ?? 0) > 0) fixes.proposals += await propose(db, 'payments_unsettled', `${count} card payments are still pending after 2 hours and Stripe has not settled them. Please look at them in the Stripe dashboard.`, { count });
  }

  // Fix 2: rooms LiveKit already closed but the database still shows live.
  if (livekitRooms) {
    const { data: live } = await db.from('rooms').select('livekit_room, updated_at').eq('status', 'live');
    for (const room of staleRooms((live ?? []) as { livekit_room: string; updated_at: string }[], livekitRooms, Date.now())) {
      const { error } = await db.rpc('internal_end_stream_by_livekit_room', { p_livekit_room: room });
      if (!error) fixes.staleRoomsEnded++;
    }
  }

  // Proposal: database getting big (the free plan's limit is 500 MB).
  const { data: snap } = await db.rpc('internal_health_snapshot');
  const size = Number((snap as { db_size_mb?: number } | null)?.db_size_mb ?? 0);
  if (size > 400) fixes.proposals += await propose(db, 'db_size', `The database is ${size} MB. Consider upgrading the Supabase plan or archiving old data (owner decision).`, { size_mb: size });

  return { checks, fixes };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: { code: 'method_not_allowed' } }, 405);
  const db = adminClient();
  const { data: keyOk } = await db.rpc('internal_health_key_ok', { p_key: req.headers.get('x-health-key') ?? '' });
  if (keyOk !== true) return json({ error: { code: 'forbidden' } }, 403);

  if (new URL(req.url).searchParams.get('report') === 'weekly') {
    const since = new Date(Date.now() - 7 * 86400_000).toISOString();
    const [{ data: runs }, { data: snap }] = await Promise.all([
      db.from('health_runs').select('ok, checks, fixes').gte('ran_at', since).limit(5000),
      db.rpc('internal_health_snapshot'),
    ]);
    const stats = weeklyStats((runs ?? []) as { ok: boolean; checks: Check[]; fixes: Partial<Fixes> | null }[]);
    const s = (snap ?? {}) as Record<string, number>;
    const fail = Object.entries(stats.failures).map(([k, v]) => `<li>${k}: ${v} failed checks</li>`).join('') || '<li>No failures</li>';
    await notify('Zynalive weekly health report', `<h2>Weekly health report</h2><p>Uptime: <b>${stats.uptimePct ?? '–'}%</b> over ${stats.runs} checks.</p><ul>${fail}</ul>
      <p>Automatic fixes: ${stats.fixes.paymentsCredited} payments credited (Stripe confirmed), ${stats.fixes.paymentsFailed} expired payments closed, ${stats.fixes.staleRoomsEnded} stuck live rooms ended, ${stats.fixes.proposals} proposals for you.</p>
      <p>This week: ${s.new_users_7d ?? 0} new users, ${s.payments_7d ?? 0} paid recharges. Database ${s.db_size_mb ?? '?'} MB.</p>`, { type: 'weekly', ...stats, snapshot: s });
    return json({ ok: true, report: stats });
  }

  const started = Date.now();
  const { checks, fixes } = await runChecks(db);
  const { ok } = summarize(checks);
  const { data: prev } = await db.from('health_runs').select('ok').order('ran_at', { ascending: false }).limit(12);
  const prevOk = prev?.length ? (prev[0] as { ok: boolean }).ok : null;
  let failStreak = 0;
  for (const r of prev ?? []) { if ((r as { ok: boolean }).ok) break; failStreak++; }
  await db.from('health_runs').insert({ ok, checks, fixes, duration_ms: Date.now() - started });

  const alert = shouldAlert(prevOk, ok, failStreak);
  if (alert) {
    const subject = alert === 'recovered' ? 'Zynalive: all checks passing again' : `Zynalive: ${summarize(checks).failed.join(', ')} failing`;
    await notify(subject, alertHtml(alert, checks), { type: alert, checks });
  }
  return json({ ok, checks, fixes, alert });
});
