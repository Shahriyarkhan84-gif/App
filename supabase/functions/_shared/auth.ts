import { createRemoteJWKSet, decodeJwt, jwtVerify } from 'npm:jose@5';

import { HttpError, requireEnv } from './cors.ts';
import { adminClient } from './supabase.ts';

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;
let supabaseJwks: ReturnType<typeof createRemoteJWKSet> | undefined;

/**
 * Verifies the Clerk session token sent by the app and returns the Clerk user id.
 * CLERK_ISSUER is your Clerk Frontend API URL, e.g. https://example.clerk.accounts.dev
 */
export async function requireUser(req: Request): Promise<{ userId: string }> {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'not_authenticated');

  const issuer = requireEnv('CLERK_ISSUER').replace(/\/$/, '');
  jwks ??= createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));

  try {
    const { payload } = await jwtVerify(token, jwks, { issuer });
    if (!payload.sub) throw new Error('no sub');
    return { userId: payload.sub };
  } catch {
    throw new HttpError(401, 'not_authenticated', 'Invalid session');
  }
}

/**
 * Like requireUser, but also accepts a Supabase Auth session -- a staff account created through
 * "Create staff ID" (owner, 17 Dec 2026) signs in that way, not through Clerk, so requireUser alone
 * would reject them as the *caller* even once the callee-side fix (returning auth_user_id) lets
 * them be the *target* of a reset. Same check requesting_user_id() uses at the SQL level: the
 * token's iss claim says which issuer signed it. Resolves back to the caller's profiles.id via
 * auth_user_id, since that -- not the raw Supabase Auth uuid -- is what every RPC expects.
 * Deliberately not folded into requireUser itself: that function is shared by money-critical
 * functions (coins-checkout, payouts-send, refund-send, …) that this change must not touch.
 */
export async function requireStaffUser(req: Request): Promise<{ userId: string }> {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'not_authenticated');

  let iss: string | undefined;
  try {
    iss = decodeJwt(token).iss;
  } catch {
    throw new HttpError(401, 'not_authenticated', 'Invalid session');
  }
  if (!iss?.endsWith('/auth/v1')) return requireUser(req);

  const supabaseUrl = requireEnv('SUPABASE_URL').replace(/\/$/, '');
  supabaseJwks ??= createRemoteJWKSet(new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`));
  try {
    const { payload } = await jwtVerify(token, supabaseJwks, { issuer: `${supabaseUrl}/auth/v1` });
    if (!payload.sub) throw new Error('no sub');
    const { data, error } = await adminClient().from('profiles').select('id').eq('auth_user_id', payload.sub).maybeSingle();
    if (error || !data) throw new Error('no profile');
    return { userId: data.id as string };
  } catch {
    throw new HttpError(401, 'not_authenticated', 'Invalid session');
  }
}
