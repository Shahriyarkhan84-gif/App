// Starts a Didit business (KYB) verification for an agency. Mirrors didit-session's KYC flow;
// the result arrives via the same didit-webhook, extended to handle business.* events.
import { requireUser } from '../_shared/auth.ts';
import { handler, HttpError, json, readJson, rpcError } from '../_shared/cors.ts';
import { createBusinessSession } from '../_shared/didit.ts';
import { rateLimit } from '../_shared/redis.ts';
import { returnUrl } from '../_shared/stripe.ts';
import { adminClient } from '../_shared/supabase.ts';

Deno.serve(
  handler(async (req) => {
    const { userId } = await requireUser(req);
    await rateLimit('didit-business-session', userId, 5, '1 h');

    const { returnTo, language } = await readJson<{ returnTo: string; language: string }>(req);
    const db = adminClient();

    const { data: agency } = await db.from('agencies').select('id, verification_status').eq('manager_id', userId).maybeSingle();
    if (!agency) throw new HttpError(403, 'not_an_agency_manager');
    if (agency.verification_status === 'approved') throw new HttpError(409, 'already_verified');
    if (agency.verification_status === 'in_review') throw new HttpError(409, 'verification_in_review');

    const session = await createBusinessSession({
      vendorData: `biz:${agency.id}`,
      callback: returnUrl('/verify-return', returnTo),
      language: typeof language === 'string' && /^[a-z]{2}$/.test(language) ? language : undefined,
    });

    const { error } = await db.rpc('internal_start_agency_verification', { p_agency: agency.id, p_session_id: session.session_id });
    if (error) rpcError(error);

    return json({ url: session.url });
  }),
);
