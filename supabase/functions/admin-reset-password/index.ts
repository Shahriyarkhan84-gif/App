// Admin console → user card → "Reset password" (staff accounts only). The staff portals have no
// self-service reset, so the admin sets a new temporary password here and passes it on privately.
// Who may reset whom is decided in the database (internal_staff_password_reset, which also writes the
// audit line, never the password); the new password is set in Clerk with the server-only secret,
// other sessions are signed out, and the password is returned once to the admin and stored nowhere.
import { requireUser } from '../_shared/auth.ts';
import { handler, HttpError, json, readJson, requireEnv, rpcError } from '../_shared/cors.ts';
import { fetchWithTimeout } from '../_shared/http.ts';
import { temporaryPassword } from '../_shared/password.ts';
import { rateLimit } from '../_shared/redis.ts';
import { adminClient } from '../_shared/supabase.ts';

Deno.serve(
  handler(async (req) => {
    const { userId } = await requireUser(req);
    await rateLimit('admin-reset-password', userId, 10, '1 h');
    const { user_id: target } = await readJson<{ user_id: string }>(req);
    if (typeof target !== 'string' || !/^user_[A-Za-z0-9]+$/.test(target)) throw new HttpError(400, 'invalid_user');
    const clerkSecret = requireEnv('CLERK_SECRET_KEY');

    const { data, error } = await adminClient().rpc('internal_staff_password_reset', { p_admin: userId, p_target: target });
    if (error) rpcError(error);

    const password = temporaryPassword();
    const res = await fetchWithTimeout(`https://api.clerk.com/v1/users/${encodeURIComponent(target)}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${clerkSecret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password, sign_out_of_other_sessions: true }),
    });
    if (!res.ok) {
      console.error('clerk password update failed', res.status, await res.text());
      throw new HttpError(502, 'auth_provider_error', 'Could not set the new password. Please try again.');
    }
    return json({ password, name: (data as { name?: string } | null)?.name ?? null });
  }),
);
