import { createRemoteJWKSet, jwtVerify } from 'jose';

import { ApiError } from './errors';

const jwksByIssuer = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

/** The bearer token from an Authorization header, or null. */
export function bearer(header: string | null | undefined): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(header ?? '');
  return m ? m[1] : null;
}

/**
 * Verifies a Clerk session token (signature from the issuer's JWKS, issuer, expiry and, when set,
 * the authorized party) and returns the Clerk user id. Anything else is 401 not_authenticated.
 */
export async function verifyClerk(token: string | null, issuer: string, parties?: string): Promise<string> {
  if (!token) throw new ApiError(401, 'not_authenticated');
  const iss = issuer.replace(/\/$/, '');
  let jwks = jwksByIssuer.get(iss);
  if (!jwks) { jwks = createRemoteJWKSet(new URL(`${iss}/.well-known/jwks.json`)); jwksByIssuer.set(iss, jwks); }
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer: iss });
    const allowed = (parties ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (allowed.length && typeof payload.azp === 'string' && !allowed.includes(payload.azp)) throw new Error('azp');
    if (typeof payload.sub !== 'string' || !payload.sub) throw new Error('sub');
    return payload.sub;
  } catch {
    throw new ApiError(401, 'not_authenticated', 'Invalid session');
  }
}
