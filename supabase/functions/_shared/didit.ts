import { HttpError, requireEnv } from './cors.ts';
import { fetchTimeout } from './http.ts';

const BASE = 'https://verification.didit.me/v3';

async function didit(path: string, init: RequestInit = {}) {
  const res = await fetchTimeout(`${BASE}${path}`, {
    ...init,
    headers: { 'x-api-key': requireEnv('DIDIT_API_KEY'), 'Content-Type': 'application/json', ...init.headers },
  }, 10_000);
  if (!res.ok) {
    console.error('Didit API error', path, res.status, await res.text().catch(() => ''));
    throw new HttpError(502, 'verification_unavailable', 'Verification service unavailable');
  }
  return res.json();
}

export async function createSession(opts: { vendorData: string; callback?: string; language?: string }) {
  return (await didit('/session/', {
    method: 'POST',
    body: JSON.stringify({
      workflow_id: requireEnv('DIDIT_WORKFLOW_ID'),
      vendor_data: opts.vendorData,
      ...(opts.callback ? { callback: opts.callback } : {}),
      ...(opts.language ? { language: opts.language } : {}),
    }),
  })) as { session_id: string; url: string; status: string };
}

/** Same as createSession but for a business (KYB) -- a separate workflow and vendor_data namespace
 * (`biz:<agency id>`) so an agency's business verification never collides with its owner's KYC. */
export async function createBusinessSession(opts: { vendorData: string; callback?: string; language?: string }) {
  return (await didit('/session/', {
    method: 'POST',
    body: JSON.stringify({
      workflow_id: requireEnv('DIDIT_KYB_WORKFLOW_ID'),
      vendor_data: opts.vendorData,
      ...(opts.callback ? { callback: opts.callback } : {}),
      ...(opts.language ? { language: opts.language } : {}),
    }),
  })) as { session_id: string; url: string; status: string };
}

type Decision = {
  status: string;
  id_verifications?: { status?: string; document_type?: string; issuing_country?: string }[];
  liveness_checks?: { status?: string }[];
  face_matches?: { status?: string }[];
};

export type TransactionResult = {
  uuid: string;
  txn_id: string;
  status: 'APPROVED' | 'IN_REVIEW' | 'DECLINED' | 'AWAITING_USER';
  score: number;
};

/**
 * Screens one money movement (Zynalive owner, 27 Dec 2026: coin purchases, host payouts, gift
 * sends). `transactionId` must be unique per call -- a retried id is treated as already recorded,
 * never re-screened. On provider failure this returns null (monitor, don't block the user's
 * money on Didit's uptime) rather than throwing; callers decide whether that's acceptable for the
 * flow they're screening (a payout should probably hold, a gift send can just log and move on).
 */
export async function screenTransaction(opts: {
  transactionId: string;
  category: 'finance' | 'user_event';
  direction: 'inbound' | 'outbound';
  amount: number;
  currency: string;
  vendorData: string;
  fullName: string;
  counterpartyName?: string;
}): Promise<TransactionResult | null> {
  try {
    const res = await didit('/transactions/', {
      method: 'POST',
      body: JSON.stringify({
        transaction_id: opts.transactionId,
        transaction_category: opts.category,
        transaction_details: { direction: opts.direction, amount: opts.amount, currency: opts.currency, currency_kind: 'fiat' },
        subject: { entity_type: 'individual', vendor_data: opts.vendorData, full_name: opts.fullName },
        ...(opts.counterpartyName ? { counterparty: { full_name: opts.counterpartyName } } : {}),
      }),
    });
    return res as TransactionResult;
  } catch (err) {
    console.error('didit transaction screen failed', opts.transactionId, err);
    return null;
  }
}

/**
 * Logs an auth/security event for Didit's event monitoring (Zynalive owner, 27 Dec 2026). Fire
 * and forget from the caller's point of view: event monitoring must be explicitly enabled for
 * this application, and until it is every call 403s with event_monitoring_disabled -- swallow
 * that quietly rather than failing the auth flow it's attached to. `eventId` is the idempotency
 * key: reuse never double-counts.
 */
export async function trackAuthEvent(opts: {
  eventId: string;
  action: 'signup' | 'login' | 'login_failed' | 'logout' | 'password_reset' | 'mfa_challenge' | 'mfa_reset';
  vendorData: string;
  ip?: string;
}): Promise<void> {
  try {
    await didit('/events/', {
      method: 'POST',
      body: JSON.stringify({
        event_id: opts.eventId,
        event_category: 'auth',
        action_type: opts.action,
        occurred_at: new Date().toISOString(),
        subject: { vendor_data: opts.vendorData, entity_type: 'individual' },
        ...(opts.ip ? { device_context: { network_context: { ip_address: opts.ip } } } : {}),
      }),
    });
  } catch (err) {
    console.error('didit auth event failed', opts.action, err);
  }
}

/** Reads the authoritative decision from Didit and keeps only non-PII fields. */
export async function getDecisionSummary(sessionId: string) {
  const d = (await didit(`/session/${encodeURIComponent(sessionId)}/decision/`)) as Decision;
  const id = d.id_verifications?.[0];
  return {
    status: d.status,
    summary: {
      id_status: id?.status ?? null,
      document_type: id?.document_type ?? null,
      issuing_country: id?.issuing_country ?? null,
      liveness_status: d.liveness_checks?.[0]?.status ?? null,
      face_match_status: d.face_matches?.[0]?.status ?? null,
    },
  };
}

// Webhook signatures ------------------------------------------------------------------------

async function hmacHex(secret: string, message: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Whole-valued floats become ints, as in Didit's canonical form (JSON.parse already does this). */
function shortenFloats(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(shortenFloats);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shortenFloats(v)]));
  if (typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value)) return Math.trunc(value);
  return value;
}

/**
 * Canonical JSON signed by Didit's X-Signature-V2: keys sorted recursively, compact separators,
 * Unicode left unescaped (Python json.dumps(shorten_floats(body), sort_keys=True,
 * separators=(",", ":"), ensure_ascii=False)).
 */
export function canonicalJson(value: unknown): string {
  const v = shortenFloats(value);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const obj = v as Record<string, unknown>;
    return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

export type DiditWebhook = {
  event_id?: string; session_id?: string; status?: string; webhook_type: string; vendor_data?: string;
  timestamp?: number; transaction_id?: string; [key: string]: unknown;
};

export type VerifiedWebhook = {
  body: DiditWebhook;
  /** Which header matched. 'simple' only authenticates timestamp/session/status/type, never the decision. */
  method: 'v2' | 'raw' | 'simple';
};

/**
 * Verifies a Didit webhook against the destination secret (and, during a 24-hour rotation, the
 * *-Previous headers). Order, per Didit: X-Signature-V2 (canonical JSON), then X-Signature (exact raw
 * bytes), then the deprecated X-Signature-Simple. Constant-time comparison throughout. Only after a
 * signature matches is freshness checked, and against the SIGNED body `timestamp` (within 5 minutes),
 * never the unsigned X-Timestamp header, which a replay could refresh without breaking the signature.
 * Returns null when nothing verifies or the event is stale.
 */
export async function verifyWebhook(headers: Headers, rawBody: string, secret: string, nowSeconds = Date.now() / 1000): Promise<VerifiedWebhook | null> {
  let body: DiditWebhook;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;

  const header = (name: string) => [headers.get(name), headers.get(`${name}-previous`)].filter((v): v is string => !!v).map((v) => v.trim().toLowerCase());
  const matches = async (message: string, sigs: string[]) => {
    if (!sigs.length) return false;
    const expected = await hmacHex(secret, message);
    let ok = false;
    for (const sig of sigs) ok = timingSafeEqual(expected, sig) || ok; // check every candidate
    return ok;
  };

  let method: VerifiedWebhook['method'] | null = null;
  if (await matches(canonicalJson(body), header('x-signature-v2'))) method = 'v2';
  else if (await matches(rawBody, header('x-signature'))) method = 'raw';
  else if (await matches(`${body.timestamp ?? ''}:${body.session_id ?? ''}:${body.status ?? ''}:${body.webhook_type ?? ''}`, header('x-signature-simple'))) method = 'simple';
  if (!method) return null;

  const ts = Number(body.timestamp);
  if (!Number.isInteger(ts) || Math.abs(nowSeconds - ts) > 300) return null;
  return { body, method };
}
