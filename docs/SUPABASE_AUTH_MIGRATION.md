# Moving login off Clerk, onto Supabase Auth

Owner decision, 17 Dec 2026: **Supabase Auth for logins, Clerk retired.** Everything else stays as
already decided — the Cloudflare D1/Workers move (`docs/CLOUDFLARE_MIGRATION.md`) continues, LiveKit
and Stripe/stores stay. This replaces only the login provider, not the NestJS/Prisma/AWS rewrite in
`docs/MIGRATION_PLAN.md`, which is a separate, older, undeployed plan and is not part of this change.

This is a real migration, not a config flip: every table's row-level security reads the signed-in
user's id straight out of the Clerk JWT today (`requesting_user_id()`), every screen in the app signs
in with Clerk, and the live Cloudflare Worker (`workers/api`) verifies Clerk tokens directly. All three
have to change, and it has to stay additive — Clerk working for every existing user — until each part
is proven, because **this branch deploys straight to production on every push**, and there is no
staging environment for either the app or the database.

## Current architecture (dual-auth, Phase 0)

```
                    Users
                    │
      ┌─────────────┴─────────────┐
      │                           │
   Clerk Auth                Supabase Auth
      │                           │
      └─────────────┬─────────────┘
                    │
          User Database / App
```

Every existing user still signs in through Clerk, unchanged. Supabase Auth is the new path, used today
only by the staff pilot (Marvin's account, plus her Zynalive-ID sign-in — `docs/CHANGELOG.md` 0.54.14
and 0.54.17). Both sides converge at `requesting_user_id()` (below), which maps either token type to
the same `profiles` row via `auth_user_id` — that's the one seam the rest of the app, the database and
its RLS policies go through without needing to know which provider a given request came from.

## Why not a one-step cutover

- **Existing users can't be carried over automatically.** Clerk holds their password hashes; Supabase
  Auth can't read them. Clerk's dashboard export may include bcrypt digests that Supabase's admin
  `createUser` can accept directly (worth checking before assuming everyone resets) — but until that's
  confirmed, assume every current user resets their password once, deliberately, not by surprise.
- **Native app builds have Clerk compiled in.** Turning Clerk off is only possible once a new build
  ships and old versions are forced to update (`docs/CHANGELOG.md`'s update-reminder mechanism already
  exists for this). The three staff web portals (admin./agency./reseller.zynalive.com) don't have this
  problem — no app store, no old binaries — so they can move first.
- **The Cloudflare Worker checks Clerk tokens today** (`workers/api`: "the user id comes only from a
  verified Clerk token"). Retiring Clerk means the Worker needs to accept Supabase Auth tokens too,
  independently of the database-side change below. Phase 0 doesn't touch this — the staff portals talk
  to Supabase RPCs directly, not the Worker — but it has to happen before Clerk can actually be turned
  off for everyone.

## The core database change

`requesting_user_id()` currently does this (added deliberately, `20261019030000_security_fixes.sql`,
specifically to keep Supabase Auth tokens from being treated as a real identity — this gets changed,
not removed, for exactly the reason it was added):

```sql
select case when coalesce(auth.jwt() ->> 'iss', '') like '%/auth/v1' then null
            else nullif(auth.jwt() ->> 'sub', '') end
```

`profiles.id` is `text` holding Clerk's user ids; Supabase Auth users get their own `uuid`. Rather than
changing every foreign key in the schema, add a mapping column and teach the one function every policy
and RPC already goes through:

```sql
alter table public.profiles add column auth_user_id uuid unique;

create or replace function public.requesting_user_id()
returns text language sql stable set search_path = ''
as $$
  select case
    when coalesce(auth.jwt() ->> 'iss', '') like '%/auth/v1'
      then (select id from public.profiles where auth_user_id = auth.uid())
    else nullif(auth.jwt() ->> 'sub', '')
  end
$$;
```

A Supabase Auth token with no matching `profiles.auth_user_id` still resolves to `null` — the
hardening's intent (don't treat an unmapped Supabase token as a real user) is kept, not weakened.

**Known follow-on work, not yet done:** `staff_second_factor_ok()` reads Clerk's `fva` claim and
`staff_step_ups` is keyed on Clerk's `sid`; Supabase Auth JWTs carry `session_id` and `aal` instead, so
two-step verification for a Supabase-Auth-login staff account needs that function taught both claim
shapes before enforcement is safe. **Phase 0 ships without this** — a real, stated gap, not a
silently-dropped one. Until it's built, treat a new Supabase-Auth staff account the way the owner
already treats a brand-new staff account today: the owner is trusted with the password, and two-step
goes on as soon as it's wired up for this login path.

`src/lib/supabase.tsx` authenticates the Supabase client with `accessToken: async () => getToken()`
("third-party auth" mode) — when a client is created this way, `supabase.auth.*`'s own session methods
aren't the thing authenticating requests, so a screen signed in with Supabase Auth needs its own client
instance (or the accessToken resolver swapped to read the Supabase Auth session instead of Clerk's).
Phase 0's staff portals get a separate client for this reason; the consumer app's shared client doesn't
change in Phase 0.

## Phases

| Phase | What | Risk |
|---|---|---|
| **0 — Staff portals pilot (this change)** | `auth_user_id` column + updated `requesting_user_id()` (additive — every existing Clerk login keeps working unchanged). Admin-only Edge Function creates a Supabase Auth user (`auth.admin.createUser`, same pattern as `admin-reset-password`'s admin-only check) for one staff account — Marvin: admin + agency owner + reseller, verified. Staff portals' sign-in screen accepts Supabase Auth email+password for accounts that have one. No native build needed (web only). | Low — nothing existing changes behavior |
| **1 — Both systems live everywhere** | Consumer app gets the same dual-auth support; new native build ships with both Clerk and Supabase Auth sign-in options. | Medium — new code paths in the live app, but Clerk still works throughout |
| **2 — Move existing users** | Check Clerk's export for password hashes first. If usable: bulk-create Supabase Auth users with those hashes, no resets needed. If not: a one-time "set a new password" prompt, timed and communicated, not silent. | High — real accounts, real money in wallets |
| **3 — Cloudflare Worker accepts Supabase Auth tokens** | `workers/api`'s token check extended to verify Supabase Auth JWTs alongside Clerk's, before Clerk can be dropped anywhere the Worker is in the path. | Medium |
| **4 — Turn Clerk off** | Only after old app versions are retired (store update-forcing) and phases 1–3 hold with no rollback for a real waiting period. Remove `@clerk/*` packages, `CLERK_*` secrets, the Clerk webhook. | Low if 1–3 held |

## Owner setup needed before Phase 0 can run for real

- Supabase project's email settings (SMTP via Resend, already used for one-time codes) — needed if
  Supabase Auth sends any email (password-set links, etc.); not needed if the owner sets Marvin's
  password directly and hands it to her, same as today's Clerk staff-password pattern.
- Confirm Supabase project auth sign-ups are restricted the same way Clerk's are today (no open
  self-serve sign-up on the staff portals) before Phase 1 touches the consumer-facing app.

## Status

- **Phase 0 shipped** (17 Dec 2026): `auth_user_id` column, updated `requesting_user_id()`, Marvin's
  staff pilot account, staff-portal and consumer-app Supabase-Auth sign-in, and Zynalive-ID sign-in for
  Supabase-Auth staff accounts (`docs/CHANGELOG.md` 0.54.14, 0.54.16, 0.54.17).
- Phases 1–4 not started.
