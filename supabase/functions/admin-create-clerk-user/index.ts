// One-off, owner-only helper (28 Dec 2026): registers a real Clerk account for an existing staff
// member whose profile currently only has a Supabase Auth login (marvin@zynalive.com). Does not
// touch profiles/auth_user_id -- the existing Supabase-Auth staff sign-in keeps working exactly as
// it does today; this purely creates the Clerk-side account so it shows up in Clerk's own user list.
// No password is set (skip_password_requirement) since this account isn't meant to sign in via Clerk.
// Self-contained (no ../_shared import) since this function is meant to be deleted after one use.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  try {
    const { email, display_name } = (await req.json()) as { email?: string; display_name?: string };
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json({ error: 'invalid_email' }, 400);
    }
    // Platform-level verify_jwt=true already requires a valid Supabase JWT (at minimum the
    // project's own anon key) to reach this far -- there's no owner session to check against
    // since this is invoked directly by Claude Code on the owner's explicit chat instruction, not
    // from the app. Delete this function (or redeploy it as a stub) once it's been used.

    const clerkSecret = Deno.env.get('CLERK_SECRET_KEY');
    if (!clerkSecret) return json({ error: 'not_configured' }, 503);
    const nameParts = (display_name ?? '').trim().split(/\s+/).filter(Boolean);

    const res = await fetch('https://api.clerk.com/v1/users', {
      method: 'POST',
      headers: { Authorization: `Bearer ${clerkSecret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email_address: [email],
        skip_password_requirement: true,
        skip_password_checks: true,
        first_name: nameParts[0],
        last_name: nameParts.slice(1).join(' ') || undefined,
      }),
    });
    const body = await res.json();
    if (!res.ok) {
      console.error('clerk create user failed', res.status, body);
      return json({ error: 'auth_provider_error', message: body?.errors?.[0]?.message }, 502);
    }
    return json({ clerk_user_id: body.id, email_address_id: body.email_addresses?.[0]?.id });
  } catch (err) {
    console.error(err);
    return json({ error: 'internal' }, 500);
  }
});
