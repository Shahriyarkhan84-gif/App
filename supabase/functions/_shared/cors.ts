export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  // Every header the Supabase SDK sends (supabase-js/cors SUPABASE_HEADERS) plus x-region, which
  // functions.invoke({ region }) adds and that list leaves out. A missing one makes the browser's
  // preflight fail, so web calls die with "Failed to send a request to the Edge Function".
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage, x-region',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** Consistent error shape: { error: { code, message } }. Never leaks internals. */
export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}

// Business-rule exceptions raised by our Postgres RPCs, safe to show clients.
const RPC_ERRORS: Record<string, number> = {
  not_authenticated: 401,
  forbidden: 403,
  account_restricted: 403,
  banned_from_room: 403,
  not_a_host: 403,
  invalid_package: 400,
  room_not_live: 409,
  // Owner's ID-verification lock rule (28 Dec 2026): once approved, no further verification
  // attempts -- 403 (a permanent rule), not 409 (a state that might change if you retry later).
  already_verified: 403,
  verification_required: 403,
  withdrawal_pending: 409,
  invalid_agency_code: 400,
  agency_code_required: 400,
  already_reviewed: 409,
  under_18: 403,
  invalid_purchase: 400,
  invalid_provider: 400,
  purchase_not_yours: 403,
  user_not_found: 404,
  not_found: 404,
  not_staff: 403,
  not_yourself: 400,
  invalid_role: 400,
  name_required: 400,
};

/** Converts a Supabase RPC error into an HttpError (known codes) or rethrows. */
export function rpcError(error: { message?: string } | null): never {
  const code = error?.message ?? 'rpc_failed';
  if (code in RPC_ERRORS) throw new HttpError(RPC_ERRORS[code], code);
  throw new Error(`RPC failed: ${code}`);
}

/** Wraps a handler with CORS preflight and uniform JSON errors; details are logged server-side only. */
export function handler(fn: (req: Request) => Promise<Response>) {
  return async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (req.method !== 'POST') return json({ error: { code: 'method_not_allowed', message: 'Use POST' } }, 405);
    try {
      return await fn(req);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: { code: err.code, message: err.message } }, err.status);
      console.error(err);
      return json({ error: { code: 'internal', message: 'Something went wrong' } }, 500);
    }
  };
}

export function requireEnv(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new HttpError(503, 'not_configured', `${name} is not configured`);
  return value;
}

export async function readJson<T>(req: Request): Promise<Partial<T>> {
  try {
    return (await req.json()) as Partial<T>;
  } catch {
    throw new HttpError(400, 'invalid_json');
  }
}
