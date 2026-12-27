// Owner console → "Admins & staff" → "Create staff ID". Until now a brand-new staff login had to be
// made by hand against the live database (internal_create_staff_account). This lets the owner create
// one from the console instead: a Supabase Auth account (email + a temporary password this function
// generates) linked to a new profile at a role the owner picks. Who may do this, and at what role, is
// decided in internal_owner_create_staff_id (never OWNER_ADMIN, same rule as set_user_role); the
// password is returned once to the owner and stored nowhere.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { requireUser } from '../_shared/auth.ts';
import { handler, HttpError, json, readJson, requireEnv, rpcError } from '../_shared/cors.ts';
import { temporaryPassword } from '../_shared/password.ts';
import { rateLimit } from '../_shared/redis.ts';
import { adminClient } from '../_shared/supabase.ts';

const ROLES = ['SUPER_ADMIN', 'AGENCY_ADMIN', 'AGENCY_MEMBER'] as const;
type Role = (typeof ROLES)[number];

Deno.serve(
  handler(async (req) => {
    const { userId } = await requireUser(req);
    await rateLimit('admin-create-staff-id', userId, 10, '1 h');
    const { display_name, email, role } = await readJson<{ display_name: string; email: string; role: Role }>(req);
    if (typeof display_name !== 'string' || !display_name.trim()) throw new HttpError(400, 'name_required');
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'invalid_email');
    if (typeof role !== 'string' || !ROLES.includes(role as Role)) throw new HttpError(400, 'invalid_role');

    // Check the owner first, with the caller's own token: internal_owner_create_staff_id checks
    // this too, but only after a real Supabase Auth account would already have been created —
    // any signed-in user could otherwise make this function create (and probe "email_taken" on)
    // Auth accounts before being refused.
    const asCaller = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_ANON_KEY'), {
      auth: { persistSession: false },
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: isOwner, error: ownerError } = await asCaller.rpc('is_owner');
    if (ownerError) rpcError(ownerError);
    if (isOwner !== true) throw new HttpError(403, 'forbidden');

    const admin = adminClient();
    const password = temporaryPassword();
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (createError || !created?.user) {
      if (createError?.code === 'email_exists') throw new HttpError(409, 'email_taken');
      console.error('auth.admin.createUser failed', createError);
      throw new HttpError(502, 'auth_provider_error', 'Could not create the login. Please try again.');
    }

    const { data, error } = await admin.rpc('internal_owner_create_staff_id', {
      p_owner: userId,
      p_auth_user_id: created.user.id,
      p_display_name: display_name,
      p_role: role,
    });
    if (error) {
      await admin.auth.admin.deleteUser(created.user.id);
      rpcError(error);
    }

    return json({ id: (data as { id: string }).id, email, password, name: (data as { display_name: string | null }).display_name });
  }),
);
