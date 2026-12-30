// Admin console → user card → "Reset password" (staff accounts only). The staff portals have no
// self-service reset, so the admin sets a new temporary password here and passes it on privately.
// Who may reset whom is decided in the database (internal_staff_password_reset, which also writes
// the audit line, never the password). A staff account created through "Create staff ID" signs in
// through Supabase Auth, not Clerk (owner, 17 Dec 2026) -- the RPC returns auth_user_id when that's
// the case, and this function resets the matching system's password instead of always assuming
// Clerk (owner's bug list, 28 Dec 2026, item 5: the old Clerk-only reset rejected these accounts
// outright, since their profile id -- 'su_...' -- never matched Clerk's 'user_...' id format).
// The password is returned once to the admin and stored nowhere.
//
// The caller can be a Supabase-Auth staff account too, same as the target -- requireStaffUser
// (not requireUser) so a SUPER_ADMIN who signs in the new way can still reset someone else's
// password instead of getting a 401 as the caller before ever reaching the RPC above.
import { requireStaffUser } from '../_shared/auth.ts';
import { handler, HttpError, json, readJson, requireEnv, rpcError } from '../_shared/cors.ts';
import { fetchTimeout } from '../_shared/http.ts';
import { temporaryPassword } from '../_shared/password.ts';
import { rateLimit } from '../_shared/redis.ts';
import { adminClient } from '../_shared/supabase.ts';

Deno.serve(
  handler(async (req) => {
    const { userId } = await requireStaffUser(req);
    await rateLimit('admin-reset-password', userId, 10, '1 h');
    const { user_id: target } = await readJson<{ user_id: string }>(req);
    if (typeof target !== 'string' || !/^[A-Za-z0-9_]{1,64}$/.test(target)) throw new HttpError(400, 'invalid_user');

    const db = adminClient();
    const { data, error } = await db.rpc('internal_staff_password_reset', { p_admin: userId, p_target: target });
    if (error) rpcError(error);
    const result = data as { name?: string; auth_user_id?: string | null } | null;

    const password = temporaryPassword();
    if (result?.auth_user_id) {
      // Supabase Auth account: updating the password rotates its refresh tokens, signing it out
      // of other sessions the same way Clerk's sign_out_of_other_sessions did.
      const { error: authError } = await db.auth.admin.updateUserById(result.auth_user_id, { password });
      if (authError) {
        console.error('supabase auth password update failed', authError.message);
        throw new HttpError(502, 'auth_provider_error', 'Could not set the new password. Please try again.');
      }
    } else {
      const clerkSecret = requireEnv('CLERK_SECRET_KEY');
      const res = await fetchTimeout(`https://api.clerk.com/v1/users/${encodeURIComponent(target)}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${clerkSecret}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, sign_out_of_other_sessions: true }),
      }, 8_000);
      if (!res.ok) {
        console.error('clerk password update failed', res.status, await res.text());
        throw new HttpError(502, 'auth_provider_error', 'Could not set the new password. Please try again.');
      }
    }
    return json({ password, name: result?.name ?? null });
  }),
);
