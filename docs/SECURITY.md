# Security & authorization

## Roles (RBAC)

- Only Clerk sessions are signed-in users: `requesting_user_id()` ignores tokens issued by Supabase
  Auth itself (`…/auth/v1`). Keep Supabase Auth sign-ups and anonymous sign-ins **off** in the dashboard.
- Platform admin rights need an active, not deleted account.

`USER · HOST · AGENCY_MEMBER · AGENCY_ADMIN · OWNER_ADMIN · SUPER_ADMIN`
(`profiles.role`). Enforced server-side only:

- `profiles.role` / `status` have **no client UPDATE grant** (column-level
  grants allow only `display_name, bio, country, language`). `username` also has no client UPDATE
  grant (18 Dec 2026) — it's forced to always equal `user_number` (the Zynalive ID) by a server-side
  trigger, never client-set.
- **`OWNER_ADMIN` is senior to `SUPER_ADMIN` everywhere** (owner console, 17 Dec 2026 — fixed an
  inconsistency where `set_user_role` was `SUPER_ADMIN`-only and `apply_moderation_action` didn't
  protect an `OWNER_ADMIN` target at all): `is_owner()` is true only for an active, not-deleted
  `OWNER_ADMIN` (client-side: `useProfile().isOwner`, distinct from `isPlatformAdmin` which is also
  true for `SUPER_ADMIN`). Only the owner (`is_owner()`) can call `set_user_role`, and it never on
  themselves, never grants `OWNER_ADMIN`, and never changes an existing `OWNER_ADMIN`'s role —
  promoting or demoting the owner is a manual, database-level action, never a console button.
  `apply_moderation_action`: an `OWNER_ADMIN` target is never moderatable by anyone; a `SUPER_ADMIN`
  target needs `is_owner()` (otherwise `protected_account`, same as before for other staff).
  `is_platform_admin()` and `current_app_role()` are unchanged — they stay the "any staff admin" check.
- **Owner console → "Create staff ID"** (17 Dec 2026): `internal_owner_create_staff_id` is the
  server-side gate on `admin-create-staff-id` (service role only, creates the Supabase Auth account
  first with `auth.admin.createUser`, then calls this RPC to link the profile). Owner-only
  (`is_owner()`-equivalent check against the caller passed by the Edge Function); never grants
  `OWNER_ADMIN`, only `SUPER_ADMIN` / `AGENCY_ADMIN` / `AGENCY_MEMBER`. The one-time password is
  returned to the owner and stored nowhere, same as `admin-reset-password`.
- `profiles.user_number` (public 8-digit ID) is assigned by a trigger on insert and can't be changed by anyone, service role included.
- `become_host`, `create_agency`, `add_agency_member` set roles as side effects
  of authorized actions, never from client input.

## Agency isolation

`admin_agency_ids()` / `member_agency_ids()` scope every agency query:

- Agency admins/managers see earnings and moderation for **their own hosts only**; agents see
  their agency but **no financials**. They don't see who reported their hosts or their hosts'
  payout account numbers (reports and withdrawals are own-or-owner only).
- Agency staff can recruit only **unassigned** hosts, only into their agency.
- **`add_agency_member` can't poach staff either (27 Dec 2026 IDOR fix):** unless the caller
  is a platform admin, the target of `add_agency_member` must have no other agency tie —
  not already another agency's host, staff member (`agency_members`), or owner
  (`agencies.manager_id`). Before this, any agency's own admin/manager could call it on a
  user with no relationship to their agency at all (including another agency's existing
  host), silently flipping that user's `profiles.role` to `AGENCY_MEMBER` with no consent
  check. It also let a non-owner `manager` demote an existing `admin`-level member of their
  own agency (only the agency's real owner, `agencies.manager_id`, or a platform admin, may
  now touch an `admin`-level member). Test: `supabase/tests/13_idor_audit.sql`.
- The Agency portal reads everything through `agency_portal()` (security definer): only the caller's own agency;
  earnings totals and applicant phone numbers only for admins/managers; never CNIC digits, photos or Didit data.
- Agency codes are 4 random digits, issued once per agency and **permanent** (a trigger blocks any change,
  even by the owner platform). They are not secret credentials — a code only links a host who
  **passes Didit verification** to that agency. Each owner has exactly one agency. Wrong codes are rejected before any photo is sent to Didit, and
  `host-application` is rate-limited (5/day per user), which limits code guessing. Rate limits use Upstash when it is configured and otherwise a Postgres counter (`internal_rate_limit`), so they never silently switch off.
- Host ID check: Didit checks the document, matches the face on the "holding CNIC" photo against the card, and runs passive liveness on that photo (a gallery, printed or on-screen photo fails it). Auto-approval needs all three Approved; anything else waits for a person.

## Social profile

- Gallery photos only through `add_profile_photo` (same own-folder and file-exists checks as `set_avatar`, max 6). Who visited a profile is never readable; only the count comes back from `profile_card`. A profile shows totals (beans received, diamonds sent, VIP level from diamonds bought), never balances.

## Financial trust boundary

- Clients have no INSERT/UPDATE on `wallets`, `coin_transactions`, `payments`,
  `gifts`, `creator_earnings`, `withdrawals`, `platform_ledger`.
- `internal_*` functions are executable only by `service_role` (edge functions,
  worker). Coins are credited only by `internal_credit_payment()` with data Stripe itself returned: the signature-verified webhook, or `payments-reconcile` retrieving the session from Stripe.
- Replay: `processed_webhook_events` + idempotent RPCs (status checks under row
  locks, unique ledger idempotency keys).
- Prices come from `coin_packages` / `gift_catalog`; amount + currency are
  re-checked against the Stripe session before crediting.
- Automatic payouts: the database alone decides which withdrawal is paid without review
  (`private.auto_payout_block`: under the per-payout and daily limits, an account that was already
  paid once, no `account_review` in 30 days, wallet not frozen). `payouts-send` takes only what
  `internal_claim_payouts` hands it (database secret, or the signed-in host's own) and records the
  provider's answer with `internal_payout_result`; the provider is always called with the withdrawal
  id as its idempotency key. A payout the provider was asked about can only be retried, never paid
  by hand or rejected (no double payment). Provider keys are Edge Function secrets.

## Media uploads

- Only hosts who passed the ID check can publish videos (`host_verification.required_to_upload`, on by default).
- Hosts reserve an upload with `create_media_upload()`, which fixes the object
  name (`<own id>/<asset id>.<ext>`); the `uploads` bucket policy only allows
  inserting that exact reserved path while it's `awaiting_upload`. The bucket
  is private (only the service-role media worker reads sources).
- Processing state, probe results, renditions and subtitles are written only by
  the service role (`internal_media_*`); every ladder must contain an SDR rung,
  and all output paths must stay inside the asset's folder.
- Outputs are in the public `media` bucket under unguessable asset UUIDs (like
  covers); "unlisted" means not listed, not access-controlled. Removed videos
  stop resolving in the app; purge storage objects with a lifecycle rule.
- Live recordings are registered only by the signature-verified LiveKit
  webhook and only into the room host's own folder. The NestJS API accepts IVS
  recordings only from the room's own channel prefix.
- Transcripts are user speech and are passed to Claude as `<untrusted>` data.

## Regions & events

- The pricing region comes from the frozen `signup_country`; clients can't write
  it, and editing `country` has no effect on price (must-pass §4b).
- Events are created, edited, cancelled and finalized only by platform admins
  (audited). Scores come only from triggers on real gifts and ended battles;
  clients have no write grants on `event_scores`/`event_results`, and a retried
  gift (same idempotency key) never scores twice.

## Host identity verification

Verification status is written only by the service role from a signature-verified
Didit webhook, after re-reading the decision from Didit's API. Clients can't write
`hosts` or `host_verifications`. Only a non-PII summary is stored. See HOST_VERIFICATION.md.

## Host applications

CNIC photos and the full CNIC number are sent to Didit and never stored by Zynalive. Decisions are written only by `internal_submit_host_application()` (service role, after Didit's responses) or `review_host_application()` (platform admins). Clients can read only their own applications and have no write grants.

## Becoming a host is now gated by verification (17 Dec 2026)

`become_host()` (the self-serve RPC every client calls on first cover-upload/go-live/mode-change) used to grant the HOST role and a `hosts` row to anyone, with no identity check — a direct RPC call, not just the UI, could always become a host. It now refuses (`verification_required`) a caller with no `hosts` row and no `host_applications` row at status `approved`, unless the gate is switched off (`platform_settings.host_verification.required_to_become_host`, defaults on, same `private.host_verification_required()` helper and default-true behaviour as `required_to_go_live`/`required_to_withdraw`). `hosts.grandfathered` (true for every host that existed before this migration) exempts a host from that check entirely (it already has a row) and from `go_live()`'s own, separate verification check, so nobody already streaming was cut off. Two related bugs fixed in the same migration: `internal_submit_host_application()` used to call `ensure_host()` (granting the role) before the application's status was even computed, so a `declined`/`in_review` applicant still got the HOST role — it now runs only on `approved`; and `review_host_application()` (the human-review path) didn't call `ensure_host()` at all, so a later-approved `in_review` application never actually granted host access — fixed to call it on approval. Tests: `supabase/tests/20_host_verification.sql`, `supabase/tests/40_host_applications.sql`.

## Manual staff verification bypasses Didit on purpose (18 Dec 2026)

`verify_zynalive_id(p_user, p_note)` lets staff skip the entire Didit pipeline above and promote a
user straight to a verified HOST — by design, not an oversight: it's the "select user → click
Verify" flow from the owner's spec, for cases a human should decide (an agency owner who has met
the person, an admin resolving an edge case). It is gated the same way every other agency-scoped
RPC is: `is_platform_admin()` (`OWNER_ADMIN`/`SUPER_ADMIN`, any user) or the target's resolved
agency (their existing `hosts.agency_id` first — that's the agency actually vouching for them
today — falling back to their latest application's agency only if they have no `hosts` row yet)
being in the caller's `admin_agency_ids()`, with that agency itself `active` — an agency's own
owner/manager can only verify their own agency's people, never another agency's, and not at all
while their agency is suspended (platform admins are exempt from both). There is no `AGENCY_OWNER`
or `MODERATOR` role in this codebase; "agency owner" is structural
(`agencies.manager_id`/`agency_members`), same as every other agency-scoped check. The Didit path's
under-18 refusal (`profiles.age_check = 'minor'`) is enforced here too, for every caller including
platform admins, so an agency with a recruiting incentive can't use this RPC to bypass it.
`hosts.verification_method` (`'ai' | 'manual'`) records that the approval was a human decision,
not Didit's, for later audit/dashboard use — derived from whether `host_applications.reviewed_by`
is set, so it also (correctly) marks a staff `review_host_application()` approval as `manual`.
Review found the agency-precedence, suspension and minor gaps before this shipped; fixed in
`20261218020000_verify_zynalive_id_fixes.sql`. Test: `supabase/tests/20_host_verification.sql`.

**Fixed (owner's bug list, 28 Dec 2026, item 2):** this RPC bypassed Didit entirely, with nothing
in its place — an agency owner/manager (or the owner) could manually verify someone with no ID
document ever checked, and the under-18 refusal only caught a profile explicitly flagged `minor`,
letting the far more common `age_check = 'unknown'` (nobody had run an age check at all) straight
through. `verify_zynalive_id` now also requires `profiles.age_check = 'adult'` (not merely
"not minor") and a `host_applications` row on file (any path: self-serve Didit, or one an
agency/admin ran for the person) whose `id_status = 'Approved'` — an actual ID document was looked
at and matched. "Manual" now means a human finishes an identity check that already happened, not
that the check is skipped. Migration: `20261228160000_verify_zynalive_id_requires_id_check.sql`.

## Age check (18+)

- Birth dates live in `private.birthdates` (no client access) and are set once through `set_birth_date()`; the client never decides adult or minor.
- Minors are `restricted` in `user_status()`, so every action RPC that checks status refuses them, and `internal_create_payment` refuses them (`under_18`). The `/onboarding` screen only explains this.
- Accounts created before the check are `unknown` until they answer; the app sends them to `/onboarding` on next open.

## Account deletion

`internal_delete_account()` is service-role only (called by `delete-account` after verifying the Clerk JWT, and by `clerk-webhook` on `user.deleted`). It is idempotent and refuses while a withdrawal is pending. Since v2 (`20261104040000`) it erases: follows, blocks, DMs and DM preferences, notifications and their settings, push tokens, recommendations, room admin roles, party seats and requests, host applications, fan-club memberships, profile views, extra photos, pinned profiles, video views, the birth date, non-approved agency requests (approved ones lose the WhatsApp and city), the reseller listing (turned off), and the person's videos (removed). Chat and support text are blanked and the profile is anonymised. Payments, ledgers, gifts, earnings, withdrawals, reports and audit logs are kept (tax and anti-fraud; docs/legal/08). Tests: `supabase/tests/30_account_deletion.sql`.

## GraphQL and n8n

`pg_graphql` runs with the caller's JWT and the same grants and RLS as REST (no service key in the app). n8n logs in as `n8n_automation` (member of `automation_reader`), which can only read the totals-only views `automation.pending_queue` and `automation.daily_kpis`. Database → n8n events carry ids only and a shared secret (`private.automation_config`, no client access). Tests in `10_must_pass.sql`. Details: GRAPHQL_N8N.md.

## Privacy and compliance

Data map, retention, consent, processors, breach procedure and licences: `docs/legal/` (01–15). Analytics runs on the website only if the visitor turns it on in Settings → Privacy (no cookie banner since 21 Nov 2026), and can be switched off in the app (Settings → Privacy).

## Secrets

- `LIVEKIT_API_SECRET`, `STRIPE_SECRET_KEY`, webhook secrets, Upstash, Resend, Pinecone
  and `ANTHROPIC_API_KEY` live only in Supabase function secrets / the worker
  environment. The app bundles only `EXPO_PUBLIC_*` values (see ENVIRONMENT.md).
- `.env` files are git-ignored; `.env.example` files document names only.
- **Rotate the LiveKit key pair that was shared in chat earlier** (architecture note).

## AI safety

- User content (chat, reports, room titles) is fenced in `<untrusted>` tags (any fence-like tag
  inside it is removed, in any case) and system prompts instruct the model to treat it as data
  (prompt-injection defence).
- An automatic AI warning needs reports from at least 2 different people in 7 days and uses a fixed
  text; the model's words (partly written from the reporter's) are shown only to the owner.
- Paid AI calls are capped: 5 support tickets a day per person, and the worker starts at most
  `AI_DAILY_JOB_LIMIT` AI jobs a day (the rest wait in the queue).
- ffmpeg/ffprobe (parsing untrusted uploads) run with only `PATH` in their environment (no
  service-role key or database URL) and may read local files only (`-protocol_whitelist file`).
- AI may only hide content and issue warnings automatically
  (`internal_ai_moderation` rejects anything else). Restrictions, bans and
  wallet freezes are `ai_actions` proposals executed only after owner approval.
- Staff accounts can't be actioned by AI.

## Supabase security advisor

Expected findings, all by design: *signed-in users can execute SECURITY
DEFINER functions* (every public RPC checks the caller and role inside; that
is the write path — covered by `10_must_pass.sql`), *RLS enabled, no policy* on `media_views` / `processed_webhook_events` (no
client access at all). `10_must_pass.sql` asserts that anon can execute no
other public function. Anything else the advisor reports is a bug.

## IDOR audit, Stage 2 broader pass (owner's 5-stage engineering pass)

Beyond the agency-poaching fix in `13_idor_audit.sql`, a broader cross-user check
(`supabase/tests/14_idor_cross_user.sql`) confirms one regular user cannot read or edit another's
wallet, payments, withdrawals, direct messages, reports or support tickets — live-tested against a
throwaway local Postgres (`supabase/tests/run.sh`), not production, with synthetic test rows only.
Every checked table's RLS already scoped correctly to `requesting_user_id()` (or, for DMs, either
side of the conversation); no bug found or fixed in this pass. `resellers` has RLS enabled with zero
policies (default-deny for all direct client access) and is reached only through `security definer`
RPCs (`my_reseller_stock()`, `reseller_send_diamonds()`) that scope to the caller's own row — checked
and confirmed correct by reading the function bodies.

## Review checklist (per change)

AuthN/AuthZ · input validation (CHECK constraints + RPC validation) · SQLi
(parameterised RPCs, no dynamic SQL from input) · XSS (emails escape HTML) ·
CSRF (bearer tokens, no cookies) · rate limiting (Postgres counters for chat/DM/
reports; Upstash for token/checkout) · IDOR (RLS on every table) · privilege
escalation · session handling (Clerk) · webhook verification (Stripe, Clerk/Svix,
LiveKit) · data exposure (column grants hide email) · logging hygiene (no
secrets or stack traces to clients; `{ error: { code, message } }` shape).

## Staff passwords (5 Nov 2026)

- The staff portals (admin./agency./reseller./h1.zynalive.com) have no sign-up and no self-service password reset. A platform admin resets a staff account's password from the admin console via the `admin-reset-password` Edge Function (Clerk secret stays server-side). The database decides who may reset whom (`internal_staff_password_reset`: admins only, staff targets only, never the owner or yourself, super admins only by the owner) and writes an audit line without the password. The temporary password is shown once to the admin and stored nowhere; the person is signed out of every other session.

## Withdrawals need a phone code (14 Nov 2026)

Every withdrawal a host asks for needs an SMS code to their verified phone number in the app, and the database trigger `withdrawals_require_recent_code` refuses one unless the Clerk session token's `fva[0]` (minutes since the last first-factor check) is 0–10. Tokens without `fva` are let through (logged nowhere) so an older token format can't block payouts; tighten once `fva` is confirmed on live tokens.


## Admin permissions: "same as Owner but no withdrawals" (26–28 Dec 2026)

- `is_platform_admin()` is true for both `OWNER_ADMIN` and `SUPER_ADMIN` — it decides *whether*
  someone is staff, not *what* they can do. The owner-configurable `admin_permissions` table
  (`20261226230000`) and `has_admin_permission(category)` decide the latter, per SUPER_ADMIN, via
  the owner-only `set_admin_permissions(user, permissions[])`. `is_owner()` (OWNER_ADMIN) always
  passes `has_admin_permission()`, with or without a row.
- `20261226234500` wires enforcement into five categories (`users`, `hosts`, `agencies`,
  `moderation`, `support`) — their RPCs and the `reports`/`support_tickets` RLS reads now check
  `is_platform_admin() AND has_admin_permission(category)`. A trigger grants all five to any row
  that becomes SUPER_ADMIN (promotion, or a direct role write), so toggling the feature on never
  silently locks out power `is_platform_admin()` already granted; demotion away from SUPER_ADMIN
  clears the rows. Applied live 28 Dec 2026 (written 26 Dec, missed in that day's deploy).
- **`withdrawals` is a sixth category, added 28 Dec 2026, that behaves the opposite way on
  purpose.** The owner's original requirement is "ADMIN: same as Owner but NO withdrawals" — so
  unlike the other five, `withdrawals` is **never** backfilled onto existing SUPER_ADMINs and
  **never** auto-granted by the promotion trigger. Every admin starts, and stays, without
  withdrawals access until the owner explicitly grants it. Gates: the `withdrawals` SELECT RLS
  policy, `mark_withdrawal_paid`, `review_withdrawal`, `retry_payout`, and `admin_dashboard()`'s
  `payouts_due` figure (hidden, not just an empty array, when the permission is missing).
  Migration `20261228000000_withdrawals_admin_permission.sql`.
- **Tests:** `supabase/tests/11_admin_permission_enforcement.sql` — covers all six categories,
  the asymmetric default on `withdrawals`, demotion/re-promotion, and that the owner is never
  blocked by permission rows, with or without them.
- **`hosts` had two uncovered paths (owner's bug list, 28 Dec 2026, item 6).** The 26 Dec
  enforcement pass covered `admin_set_host_status` but missed `review_host_application` (and its
  `host_applications` RLS read) and `verify_zynalive_id`'s platform-admin branch — both only
  checked `is_platform_admin()`, so an admin without `hosts` could still read every applicant's
  CNIC/name and approve or decline hosts through either path. Fixed via
  `20261228180000_hosts_permission_on_review.sql` and
  `20261228190000_hosts_permission_on_verify_zynalive_id.sql`; both covered in
  `11_admin_permission_enforcement.sql` (confirmed to fail against the unpatched function first).
  A client-side gotcha from the same fix: any screen that reads a permission-gated table directly
  (not through an RPC) must check `my_admin_permissions()` itself and distinguish "no permission"
  from "the check failed/offline" — conflating them shows "No access" to everyone, owner included,
  the moment the network hiccups (`WithdrawalsSection`, `HostApplicationsSection`).
- **`admin-reset-password`'s own caller auth needed a Supabase Auth path too.** `requireUser()`
  (`_shared/auth.ts`) only verifies Clerk tokens, so a SUPER_ADMIN signed in through Supabase Auth
  (the "Create staff ID" path, 17 Dec 2026) got a 401 as the *caller*, not just as the reset
  *target*. Added `requireStaffUser()` — same issuer check `requesting_user_id()` uses at the SQL
  level (`iss` ends with `/auth/v1`), resolved back to `profiles.id` via `auth_user_id` — and used
  it only in `admin-reset-password`, deliberately not folded into `requireUser()` itself, which
  `coins-checkout`/`payouts-send`/`refund-send`/etc. also depend on unchanged.

## Staff two-step verification (20 Nov 2026)

- **What staff need:** the admin console, owner console, agency portal and reseller center open only for accounts with a password **and** an authenticator app (Account management → Two-step verification, `src/app/account/two-step.tsx`). `StaffTwoStepGate` checks this in the app. Backup codes are shown once. The owner console (`src/app/owner/index.tsx`) adds a "Security & 2FA" section that turns the switch below on/off from the console itself, instead of only `set_staff_two_step` by RPC.
- **Server-side check:** the database checks the same thing through `staff_second_factor_ok()`. It reads the second value of Clerk's `fva` claim, which is -1 when the session never passed a second factor. It is used by:
  - `is_platform_admin()`;
  - `admin_agency_ids()` / `member_agency_ids()`;
  - the `reseller_send_needs_two_step` trigger on reseller sends.
- **The switch:** `platform_settings.staff_two_step.enforced` turns the server-side check on. Off by default; the owner turns it on with `set_staff_two_step(true)` (on live as of 28 Dec 2026). That call is refused unless the caller's own session passed a second factor, so the owner can't lock themselves out, and every change is audited.
- **Tests:** `10_must_pass.sql` → "Staff two-step verification". Migration `20261120010000_staff_two_step.sql`.
- **Our own authenticator check (10 Dec 2026):** Clerk's authenticator-app option needs a paid Clerk plan and Didit codes cost money, so the 6-digit codes are now checked by the database (`20261210010000_staff_totp.sql`, RFC 6238 TOTP, ±30 s). Setup (`staff_totp_begin` → `staff_totp_confirm`) gives the authenticator key and 10 one-time backup codes; only their SHA-256 hashes are kept. A correct code (`staff_totp_verify`) marks the session as verified for 12 hours in `staff_step_ups`; `staff_second_factor_ok()` accepts that or Clerk's `fva`. Keys and hashes sit in tables with RLS on and no grants. Codes can't be replayed; 10 wrong codes lock checks for 15 minutes (wrong codes return `{ok:false}` instead of raising, so the count isn't rolled back). Turning it off or getting new backup codes needs a current code. `StaffTwoStepGate` asks for the code once per sign-in. Tests: `10_must_pass.sql` → "Staff two-step on our own server".
- **Fixed: Supabase-Auth sessions couldn't pass this check at all (28 Dec 2026).** `staff_step_up_record()`/`staff_second_factor_ok()`/`staff_totp_status()`/`staff_totp_verify()`/`set_staff_two_step()` all read the session id off the JWT's `sid` claim — Clerk-only. A Supabase-Auth staff session (e.g. Marvin's "Create staff ID" pilot account) carries its session id under `session_id` instead, so the step-up record silently never matched: the account could sign in but could never clear `staff_two_step.enforced`, locking it out of every console once that switch was on. Added `requesting_session_id()` (same `iss`-based branch as `requesting_user_id()`) and switched all five call sites to it. Migration `20261228200000_staff_two_step_supabase_auth.sql`; proved the new regression test actually fails against the unpatched functions before restoring the fix. Tests: `10_must_pass.sql` → "Staff two-step on our own server" (Supabase Auth block).
- **Also fixed the same day: the client gate skipped itself for a Supabase-Auth session.**
  `StaffTwoStepGate` checked only Clerk's `useUser()`; `!user` was true for any Supabase-Auth
  account, so it never showed the code-entry screen at all, even after the server fix above. Added
  `useStaffAuthSession()` (`src/lib/staffAuth.ts`, `getSession` + `onAuthStateChange`) and checks it
  alongside Clerk's user. Confirmed the new test (`StaffTwoStepGate.test.tsx`) fails against the
  previous gate logic.
- **Separately found and fixed: the 28 Dec login-attempt lockout never actually engaged.**
  `login_attempt_reserve`/`login_attempt_release` lived in the `private` schema; `loginLockout.ts`
  calls them via `adminClient().rpc(...)`, which PostgREST only resolves in the exposed `public`
  schema, so every real call silently failed (caught, logged, never thrown) and the 5-attempt
  lockout never engaged on any sign-in surface, for anyone. Fails open, not closed. Moved both
  functions to `public` (`20261228210000_login_attempt_lockout_schema_fix.sql`).
- **Sign-in page:** on admin./agency./reseller. addresses, `StaffSignIn` asks for the password, then the second factor. It prefers the authenticator code, then an emailed or SMS code if Clerk asks for one, then a backup code.
- **Clerk setting:** the Clerk instance must allow authenticator apps (Clerk dashboard → Multi-factor). Without it, staff can't turn the authenticator on, and the gate keeps the staff screens closed.

## Phone sign-in (optional)

Since 20 Nov 2026, SMS codes (`/phone`) can be used to sign in or sign up. Phone is never a required field. The staff portals keep email and password plus two-step verification.

Since 22 Dec 2026 (owner, "use Vonage for phone OTP", full replacement of Clerk's own SMS — the same provider Clerk used before it, Didit, was tried and reverted on 10 Dec), the code is sent and checked by Vonage Verify, not Clerk. The `phone-otp` Edge Function: `send` asks Vonage to text a 6-digit code (classic Verify API, `POST /verify/json`, sender name "Zynalive"); `verify` checks it with Vonage (`POST /verify/check/json`), and only status `0` (approved) continues. The server then finds the Clerk account with that number, or creates one for a new number (with a random `zl…` username if Clerk requires one), and returns a one-minute sign-in ticket, the same way ID login works (`signIn.create({ strategy: 'ticket' })`). Never says whether a number has an account; staff accounts, restricted accounts and accounts with two-step verification are refused (a ticket would skip their second step). Needs `VONAGE_API_KEY` and `VONAGE_API_SECRET` in Supabase secrets, and a funded Vonage account (Verify sends are billed per attempt).

Unlike the Didit-based version before it, Vonage's `check` call does not echo back which phone number a `request_id` belongs to — it only confirms the code matched that `request_id`. `send` therefore wraps Vonage's `request_id` in an HMAC-signed token keyed over `(request_id, phone, expiry)`, using the service-role key as signing secret; `verify` only accepts a token whose signature recomputes for the exact `phone` submitted, and otherwise returns `code_expired`. This closed a hole live for a few hours after the initial Vonage deploy (v16, 22 Dec): without it, a caller could request a code for their own number and then call `verify` with that code's `request_id` but a victim's `phone`, and would receive a sign-in ticket for the victim's account. Fixed same-day in v17.

**23 Dec 2026:** `phone-otp` calls Vonage through the official `@vonage/server-sdk` (`vonage.verify.start`/`.check`, imported as `npm:@vonage/server-sdk@3.32.0` — Deno resolves npm packages directly, no `package.json` needed) instead of hand-rolled `fetch()` calls to `api.nexmo.com`. Same classic Verify v1 API, same status codes, same HMAC request/phone binding above; this only replaces how the HTTP calls are made. `@vonage/messages` (the Messages/WhatsApp API) was not added — nothing in this function uses it.

## Login lockout: 5 failed attempts, reset at midnight PKT (28 Dec 2026)

Separate from the throttles below (which limit *request rate*, not failures), every sign-in surface
also counts *wrong* passwords/codes per identifier and blocks once 5 are on the books, until the
next midnight Pakistan time — a fixed daily reset, not a rolling window (owner diagram, 28 Dec 2026).
Each surface has its own counter (an ID lockout never blocks that account's email sign-in, and vice
versa):

- **ID and email** (Supabase): `private.login_attempt_reserve`/`login_attempt_release`
  (`supabase/migrations/20261228140000_login_attempt_lockout.sql`, `public.login_attempt_block`).
  The reservation happens *before* the password check, not after — the row is locked and the try is
  counted first, so parallel guesses can't all slip past the limit between a read and a write. A
  caller that didn't actually get a wrong-password answer (right password but `staff`/`restricted`/
  2FA, or a provider 5xx) releases its reservation again so it isn't charged as a failure. `id-sign-in`
  reserves on the typed ID before the lookup even runs, so an unknown ID counts too — otherwise the
  429 itself would reveal which IDs exist, undoing the account-enumeration fix below. The consumer
  email screen (`src/app/(auth)/sign-in.tsx`) and the staff portals (`StaffSignIn.tsx`, email
  identifiers only — a phone identifier there isn't covered) call a new `email-sign-in-guard` Edge
  Function right before `signIn.create()`: Clerk's own password check happens entirely on Clerk's
  servers, so this is the only place a wrong attempt can be counted on our side. It checks the
  password itself (against the same Clerk account(s) `signIn.create()` would resolve to — an email
  can have more than one stray Clerk account) purely to decide whether to count a failure; the client
  still calls `signIn.create()` afterwards for the real session, so 2FA and the new-device check are
  unaffected. The `staffAuthClient` (Supabase-Auth staff) attempt that runs first is never counted —
  it fails for every normal user by design, so counting it would lock them out after a handful of
  good logins.
- **Phone** (Cloudflare): `workers/api/src/phoneAuth.ts`, `phone_login_block` in D1
  (`workers/api/migrations/0003_phone_block_pkt.sql`). Counts a wrong code or an OTP-send request
  against the same phone; `nextMidnightPKT()` (named `nextNoonPKT` and wrongly set to noon until
  28 Dec 2026 — the diagram and the user-facing message both say midnight) computes the reset point.

All three raise/return the same code, `blocked_until_midnight_pkt`, with message "Too many login
attempts. Please try again after 12:00 AM Pakistan time." — one entry in `src/lib/errors.ts` covers
every surface.

## Sign in with ID (Zynalive ID + password)

Since 21 Nov 2026 there is `/id-login` and the `id-sign-in` Edge Function. The function's steps:
1. Rate-limit per IP (20 per 15 min) and per ID (8 per 15 min), failing closed.
2. Look up the ID number with the service-role RPC `internal_id_sign_in_lookup`, which now also returns
   `auth_user_id` when the account signs in through Supabase Auth instead of Clerk.
3. **Supabase-Auth account** (17 Dec 2026, owner; currently just the staff pilot): verify the password
   against Supabase Auth itself (`signInWithPassword`, using the account's email) and return a Supabase
   session (`{ supabaseSession: { access_token, refresh_token } }`) instead of a Clerk ticket — there is
   no Clerk identity to verify against. This path still refuses staff accounts outright whenever
   `platform_settings.staff_two_step.enforced` is on (`internal_id_sign_in_lookup`'s `reason: 'staff'`)
   — by design, routing them to the full staff sign-in screen rather than the quick ID+password one, same
   as step 4 below. That routing is intentional and unrelated to the `staff_second_factor_ok()` gap fixed
   28 Dec 2026 (next section) — a Supabase-Auth staff session now passes two-step correctly once it gets
   to that screen.
4. **Everyone else** (plain Clerk accounts): have Clerk verify the password (`POST /users/{id}/verify_password`), refuse staff, restricted accounts and accounts with Clerk two-step verification (a sign-in ticket skips second factors), and return a 60-second Clerk sign-in token.

Unknown IDs and wrong passwords get the same `wrong_id_or_password`. No password or ID is stored or logged by the function.

**Promoted staff keep ID sign-in until they set up two-step (18 Dec 2026, owner):** `add_agency_member`, `create_agency`'s manager, and joining the reseller program all flip `is_staff` the instant they run — but the person being promoted hasn't set up a staff login at that point, so `internal_id_sign_in_lookup` no longer refuses them for being staff until they've confirmed their own `staff_totp` (the app's own two-step record, `confirmed_at` set once "Set up two-step verification" on the Me page is completed). Until then, AGENCY_ADMIN, AGENCY_MEMBER, agency staff and active resellers sign in with their ID exactly as before the promotion — still needing a correct password, same as any account. `OWNER_ADMIN` and `SUPER_ADMIN` are unaffected and still refused immediately: both are created through "Create staff ID" with a temporary password handed over on the spot, not a silent promotion, so there's no lockout to fix there. A Supabase-Auth staff account is also unaffected (step 3 above).

## Website security headers (`vercel.json`, 10 Dec 2026)

Every page is sent with:
- `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY`: no other site can show Zynalive inside a frame (stops click-jacking).
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
- `Strict-Transport-Security: max-age=63072000`: browsers only use https for two years (subdomains not included, so any non-https subdomain keeps working).
- `Permissions-Policy`: only camera, microphone, fullscreen and picture-in-picture, and only for Zynalive itself; location, payment, USB, serial, Bluetooth and screen capture are off.
- `Cross-Origin-Opener-Policy: same-origin-allow-popups`: other pages can't reach into the app window; sign-in popups still work.

A full script `Content-Security-Policy` is not set yet: Clerk, LiveKit, PostHog, Sentry and the face check load from several hosts, so it needs testing in report-only mode first.

Frontend review (10 Dec 2026): no secrets in the app (only `EXPO_PUBLIC_*` values); no `dangerouslySetInnerHTML`; return links from Stripe and Didit only bounce to `zynalive://` / `exp://` (`ReturnBounce`, and `returnUrl` on the server); the update banner only opens `https://` links.

