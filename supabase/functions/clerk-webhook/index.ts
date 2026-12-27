// Clerk webhook (user.created / user.updated / user.deleted / email.created), verified with Svix.
// Mirrors identity fields into public.profiles — never roles — and sends Clerk's one-time codes
// through Resend when Clerk delivery is off for them. No other emails are sent.
import { Webhook } from 'npm:svix@1';

import { json, requireEnv } from '../_shared/cors.ts';
import { trackAuthEvent } from '../_shared/didit.ts';
import { resendFromClerkEmail, sendEmailOrFail, type ClerkEmail } from '../_shared/email.ts';
import { adminClient } from '../_shared/supabase.ts';

type ClerkUser = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  image_url: string | null;
  primary_email_address_id: string | null;
  email_addresses: { id: string; email_address: string }[];
};

Deno.serve(async (req) => {
  const body = await req.text();
  let event: { type: string; data: ClerkUser };
  try {
    event = new Webhook(requireEnv('CLERK_WEBHOOK_SECRET')).verify(body, {
      'svix-id': req.headers.get('svix-id') ?? '',
      'svix-timestamp': req.headers.get('svix-timestamp') ?? '',
      'svix-signature': req.headers.get('svix-signature') ?? '',
    }) as typeof event;
  } catch {
    return json({ error: { code: 'invalid_signature', message: 'Invalid signature' } }, 400);
  }

  // One-time codes (sign-up, sign-in, password reset) that Clerk hands to us instead of sending.
  if (event.type === 'email.created') {
    const msg = resendFromClerkEmail(event.data as unknown as ClerkEmail);
    if (!msg) return json({ ok: true, skipped: true });
    const sent = await sendEmailOrFail(msg, req.headers.get('svix-id') ?? crypto.randomUUID());
    // A failure returns 500 so Clerk retries; the idempotency key keeps a retry from sending twice.
    return sent ? json({ ok: true }) : json({ error: { code: 'email_failed', message: 'Email not sent' } }, 500);
  }

  const db = adminClient();
  const user = event.data;

  if (event.type === 'user.deleted') {
    // Deleted in Clerk (dashboard or delete-account): remove personal data, keep financial/audit history.
    const { error } = await db.rpc('internal_delete_account', { p_user: user.id });
    if (error) {
      // e.g. withdrawal_pending: still strip identity fields; staff settle the rest.
      console.error('internal_delete_account failed', error.message);
      await db.from('profiles').update({ email: null, display_name: 'Deleted user', avatar_url: null }).eq('id', user.id);
    }
    return json({ ok: true });
  }

  if (event.type === 'user.created' || event.type === 'user.updated') {
    const email =
      user.email_addresses?.find((e) => e.id === user.primary_email_address_id)?.email_address ??
      user.email_addresses?.[0]?.email_address ??
      null;
    const name = [user.first_name, user.last_name].filter(Boolean).join(' ') || null;

    // Name and photo come from Clerk only when the profile is first created; after that the user
    // edits them in the app, so updates sync just the email (and never wipe the in-app profile).
    const { data: existing } = await db.from('profiles').select('id').eq('id', user.id).maybeSingle();
    const { error } = existing
      ? await db.from('profiles').update({ email }).eq('id', user.id).is('deleted_at', null)
      : await db.from('profiles').upsert({ id: user.id, email, display_name: name, avatar_url: user.image_url }, { onConflict: 'id' });
    if (error) {
      console.error('profile upsert failed', error);
      return json({ error: { code: 'internal', message: 'Upsert failed' } }, 500);
    }
    await db.from('wallets').upsert({ user_id: user.id }, { onConflict: 'user_id', ignoreDuplicates: true });
    // No welcome email: Resend sends one-time codes only (owner, 9 Dec 2026).
    if (event.type === 'user.created') {
      await trackAuthEvent({ eventId: `signup:${user.id}`, action: 'signup', vendorData: user.id });
    }
  }

  return json({ ok: true });
});
