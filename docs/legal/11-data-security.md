# 11 · Data security

**Status: ⚠️ Strong controls in place; backups and production sign-in still needed.** Details: `docs/SECURITY.md`.

In place:
- Encryption in transit (HTTPS/TLS everywhere) and at rest (Supabase, Clerk, Stripe).
- Row level security on every table; money, roles and moderation only through checked `security definer` functions; clients never trusted for balances, prices or payment success.
- Secrets only on the server (`EXPO_PUBLIC_*` values only in the app); webhooks verified by signature or by asking the provider.
- Rate limits on user-facing functions; IP blocking; audit logs of admin actions.
- Identity photos never stored; CNIC kept as last 4 digits plus a keyed hash.
- Automated tests for authorization (`supabase/tests/10_must_pass.sql`) and deletion.
- Security advisor reviewed 4 Nov 2026: no table without RLS; one function's search path fixed.

Owner actions before launch:
- **Upgrade Supabase to Pro** for daily backups (Free has none).
- **Clerk production instance** (test keys now).
- Rotate the keys that were once shared in chat (LiveKit secret, Upstash token, Pinecone key).
- Turn on 2-step sign-in for every admin account (Clerk, Supabase, Stripe, Vercel, GitHub, Expo).
- Make the GitHub repository private.
