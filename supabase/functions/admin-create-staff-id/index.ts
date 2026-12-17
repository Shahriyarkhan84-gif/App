// Owner console → "Admins & staff" → "Create staff ID". Until now a brand-new staff login had to be
// made by hand against the live database (internal_create_staff_account). This lets the owner create
// one from the console instead: a Supabase Auth account (email + a temporary password this function
// generates) linked to a new profile at a role the owner picks. Who may do this, and at what role, is
// decided in internal_owner_create_staff_id (never OWNER_ADMIN, same rule as set_user_role); the
// password is returned once to the owner and stored nowhere.
import { requireUser } from '../_shared/auth.ts';
import { handler, HttpError, json, readJson, rpcError } from '../_shared/cors.ts';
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
