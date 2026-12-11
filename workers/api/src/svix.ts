/**
 * Verifies a Clerk (Svix) webhook: HMAC-SHA256 over `${id}.${timestamp}.${body}` with the base64 key
 * after `whsec_`, compared with each `v1,<sig>` in svix-signature. Rejects timestamps over 5 minutes off.
 */
export async function verifySvix(secret: string, id: string | null, timestamp: string | null, signature: string | null, body: string, nowSec = Math.floor(Date.now() / 1000)): Promise<boolean> {
  if (!secret || !id || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > 300) return false;
  const keyBytes = Uint8Array.from(atob(secret.replace(/^whsec_/, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${timestamp}.${body}`)));
  const expected = btoa(String.fromCharCode(...mac));
  return signature.split(' ').some((part) => { const [v, sig] = part.split(','); return v === 'v1' && timingSafeEqual(sig ?? '', expected); });
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
