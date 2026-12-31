# Changelog

## 31 Dec 2026: Fixed the admin/owner console "Secure your account first" bounce-back

A Supabase-Auth staff account (e.g. marvin, SUPER_ADMIN) signing in to admin.zynalive.com or
h1.zynalive.com saw "Secure your account first" for under a second, then bounced back to an empty
sign-in form with no error. Reproduced locally against the real backend with full network logging
(`admin.localhost`, same production Supabase project): a correct sign-in was immediately followed
by an explicit `POST /auth/v1/logout` — proving a sign-out was being triggered, not just a passively
lost session.

**Root cause**: the portal-role pre-check added to `StaffSignIn.tsx` on 31 Dec 2026 (`fd434a7`) read
`public.profiles` directly with the client's own `.from('profiles').select('role')`. `profiles` has
never had a table-level `GRANT` for `authenticated` — every other read goes through a security
definer RPC, same as money/roles/moderation (see AGENTS.md). That raw read 403'd
("permission denied for table profiles", 42501 — a GRANT error, not an RLS-empty-result), and the
client never checked `error`, only `data`, so a genuine server/permission failure looked exactly
like "no access" and signed the account straight back out.

A fix attempted earlier that day (`f1d4372`, disabling `persistSession`/`autoRefreshToken` on the
main Supabase client to rule out a dual-GoTrueClient storage race) was deployed and confirmed live,
but did not fix the bug — it was a real anti-pattern worth avoiding, but not the cause.

- `supabase/migrations/20261231000000_staff_own_role_rpc.sql`: new self-only RPC `my_staff_role()`
  (security definer, same shape as `requesting_user_id()`/`staff_totp_status()`), granted to
  `authenticated` only.
- `src/components/StaffSignIn.tsx`: portal-role check now calls `my_staff_role()` instead of reading
  `profiles` directly; a genuine RPC error now shows a real error instead of being treated as "no
  access"; the sign-out on a wrong-portal sign-in is now `scope: 'local'` (was `'global'` — ending
  every other device's session over a wrong-portal sign-in, not a security incident); the resulting
  error message now survives `RootNavigator` remounting this screen mid-check (a wrong-portal
  sign-in creates a real session, which flips `isSignedIn` and unmounts `StaffSignIn` before its own
  role-check `await` resolves, so a plain `setError(...)` was landing on an unmounted component).
- `src/lib/profile.tsx`: `ProfileProvider` checked only Clerk's `isSignedIn`/`user`, so a
  Supabase-Auth-only staff session never ran `reload()` — `profile` stayed `null` forever, so every
  `isPlatformAdmin`/`isOwner` check in `AdminConsole.tsx` silently read false for a real
  SUPER_ADMIN/OWNER_ADMIN staff account. Now also recognizes `useStaffAuthSession()`.
- `src/components/admin/ConsoleTopNav.tsx`, `src/components/PortalNoAccess.tsx`: "Sign out" only
  called Clerk's `signOut()`, so a Supabase-Auth staff session had no way to sign out of the console
  at all; both now sign out of both systems.
- Tested live against the real backend (local dev frontend on `admin.localhost`, same production
  Supabase project, full network/auth-event logging): marvin (SUPER_ADMIN) signs in, lands on
  "Secure your account first", it holds (no more `/logout`), tapping "Set up two-step verification"
  reaches the real QR code and manual key screen. A wrong-portal case wasn't separately reproduced
  live beyond code review of the remount-safe error path. Enrollment was not completed from the
  test script (left marvin's two-step off, as before) to avoid locking the real account from a
  secret only this session held.

## 31 Dec 2026: Sign In redesign (owner's pick, Figma Option A) + "Continue with Apple"

- `src/app/(auth)/sign-in.tsx`: the email and password fields now sit in a single grouped
  iOS-Settings-style card (one rounded container, thin separator between the two rows) instead of
  two separate floating fields. Same copy, placeholders, validation and submit logic as before.
- Added a full-width, black "Continue with Apple" button below the existing Sign in button, with an
  "or" divider between them — same height and pill corner radius as Sign in (52 pt, well over the
  44 pt minimum), white Ionicons `logo-apple` glyph + label, hidden on Android. Reuses
  `useSSOSignIn`'s existing `oauth_apple` flow (the same hook `welcome.tsx`'s Apple pill already
  uses), so there's still only one Apple-SSO code path in the app. This screen's background is
  always the light "Golden Hour" cream (`ForceGoldenHour`, see `src/lib/theme.ts`), so only the
  black/white-logo variant is used here.
- Note: the Apple glyph is Ionicons' built-in `logo-apple`, not Apple's own certified brand asset —
  this repo has no official Apple-brand asset file yet. Matches the icon `welcome.tsx` already uses
  for its own Apple pill; flagging in case the owner wants to source the real asset later.
- Sign Up is unchanged (owner's 9 Dec 2026 decision): it still redirects straight to `/welcome`,
  which already has its own "Continue with Apple" pill.
- `docs/DESIGN_SYSTEM.md`: documented the grouped card and Apple button, and corrected a stale line
  that still said the sign-in pages "always use the dark palette" — they've used the light "Golden
  Hour" palette via `ForceGoldenHour` since 23 Dec 2026.

## 30 Dec 2026: "Updated Xm ago" caption for stale screens (owner's pick, Figma Option A)

When a screen's background refresh fails or the device goes offline and it falls back to showing
its last-known-good data instead of blanking, it now says so: a small muted "Updated Xm ago"
caption under the header (owner's pick from a 3-option Figma review, mocked on the wallet screen).

- `src/components/StateView.tsx`: `ViewState`'s `success` can now carry `{ stale: true, loadedAt
  }`; `resolveState()` sets that when `data` is present but this refresh's `offline`/`error` flag
  is set and a `loadedAt` was passed in. New `StaleBadge` component renders the caption (muted
  `Text`, ticking roughly once a minute so it doesn't freeze at "just now" while offline);
  `StateView` renders it automatically above `children` in the `success` case — screens that don't
  pass `loadedAt` are unchanged.
- `src/lib/time.ts`: new `agoParts()` splits the existing `shortTime()` relative-time formatter
  into the pieces the translated caption needs ("now" / "{time} ago" / "yesterday" / "on {date}"),
  instead of a second time formatter.
- New `state.stale.*` i18n keys in all four catalogs (`en`, `ur`, `hi`, `bn`).
- Wired into `wallet.tsx`, `svip.tsx`, `reseller-center.tsx`, `tasks.tsx`, `host/history.tsx`,
  `host/dashboard.tsx`, `notification-settings.tsx`, `withdrawal-records.tsx`, `blocked.tsx` and
  `connections.tsx` by passing their existing `loadedAt` (from `useAsync`/`useFocusedAsync`)
  through to `resolveState`. Purely informational — it never gates or substitutes for a real
  balance/price/role check; those still go through `security definer` RPCs as before. Screens with
  a full-bleed layout, their own header inside `StateView`'s children, or several `StateView`s on
  one screen were left alone to avoid misplacing or duplicating the caption; they can opt in the
  same way later.

## 29 Dec 2026: resilience audit — timeouts, a retry-safe VIP/frame purchase, a Redis circuit breaker

Owner's 7-point resilience checklist. Full table (what exists, risk, fix) is in the audit report;
code-bug fixes only — no price, payment-provider or design changes (none were needed):

- **Timeouts**: new `supabase/functions/_shared/http.ts#fetchTimeout()` wraps `fetch` with
  `AbortController` so a stuck third-party call fails instead of hanging. Applied to every raw
  `fetch()` that had none: Pinecone (`smart-search`), Resend (`_shared/email.ts`), Expo push
  (`push-send`), the alert webhook (`health-check`), Didit (`_shared/didit.ts`,
  `host-application`), Google Play and the App Store Server API (`_shared/stores.ts`), Clerk
  (`id-sign-in`, `admin-reset-password`, `delete-account`, `phone-otp`, `email-sign-in-guard`) and
  Cloudflare D1 (`edge-cache-sync`). Left alone on purpose: `apk-publish`'s APK download/upload,
  which streams a ~100 MB file and needs a different (idle-based) timeout, not a flat one — call
  out as a follow-up, not fixed here.
- **`email-sign-in-guard`**: a Clerk network failure (not just a non-OK response) now releases the
  reserved login attempt instead of silently leaking toward the 8-strikes-per-15-min lockout — the
  same bug a timeout would have made more likely to trigger.
- **Retry-safe purchases**: `svip.tsx` (`buy_vip`) and `frames.tsx` (`buy_frame`) minted a fresh
  idempotency key on every tap, same as `GiftSheet.tsx` doesn't — if the server had already
  processed a request but the response was lost (timeout, dropped connection), tapping Buy again
  used a new key and could double-charge. Both now hold one key per purchase (per VIP level+plan;
  per frame id) across an "unknown outcome" retry, and mint a new one only after a confirmed
  success or a definite rejection (`errorCode(e) !== 'unknown'`) — the pattern `GiftSheet.tsx`
  already had right.
- **`stripe-webhook`**: `screenCoinPurchase` (fraud screening, runs after the coins are already
  credited) no longer turns a Didit hang or error into a 500 that makes Stripe needlessly re-send
  an event whose credit already landed.
- **Circuit breaker**: `_shared/redis.ts`'s `rateLimit()` and `cachedRead()` shared one Upstash
  client but no shared-outage memory — every call paid Upstash's own timeout before falling back
  to Postgres, even mid-outage. Both now share an in-memory (per isolate) breaker: after 5
  consecutive Upstash failures, calls skip straight to the Postgres fallback / a direct DB read for
  30 seconds, then probe Upstash again. No new table, so no migration or owner approval needed.
- **Reviewed, no gap found**: `send_gift`/`buy_vip`/`buy_frame` already use idempotency keys
  checked by the RPC; `internal_credit_payment` already treats a repeat call as `already_processed`
  (status check before any second credit); the Stripe webhook already verifies signatures, dedupes
  replays (`processed_webhook_events`) and lets a 500 trigger Stripe's own retry/backoff; LiveKit
  already does adaptive stream + dynacast + simulcast with a connection-quality indicator; `useAsync`
  already keeps showing the last cached result (with its age in `loadedAt`) when a background
  refresh fails, rather than blanking the screen.

Verified: `npm run typecheck`, `npm run lint`, `node scripts/check-duplicates.mjs` and full
`npm test` (157 tests, unchanged) all pass. Not run: `npm run build:web`, `bash
supabase/tests/run.sh`, `cd agents && pytest` — no web, SQL or AI-worker files were touched by
this change. Left staged, not committed or pushed, per the owner's instruction. The Edge Function
and Worker changes are not live until deployed with `supabase functions deploy`.

## 29 Dec 2026: gift region limits in the cached catalogue

- `gift-catalog` now hides region-limited gifts from viewers outside those regions (it returned every active gift).

## 29 Dec 2026: app-wide theme switched to Sunset; SVIP rebuilt on shared components

Owner picked Option A for both parts of the 10-rule design audit:

- `brands/zynalive/brand.json`'s `theme.preset` changed from `ios-glass` to `sunset` (the
  "coral and cream" look, previously only forced on for the auth flow and admin/owner console via
  `ForceGoldenHour`). `ForceGoldenHour` wrappers are now effectively no-ops (they force the palette
  the app already defaults to) and were left in place — removing them changes nothing observable
  and wasn't needed for this change. Confirmed no other hardcoded `'ios-glass'` reference exists
  outside the preset registry/type union/its own test, and that every component that reaches
  preset-specific tokens (`glassSheen`, `glassEdge`, `aurora`, etc.) does so through the generic
  `c.*` lookup, which `sunset` already defines for. Updated `src/lib/__tests__/theme.test.tsx`'s
  assertions, written for the old default, to match Sunset's actual colours.
- `src/app/svip.tsx` rebuilt on the shared component system (`Screen`/`Card`/`Button`/`Segmented`/
  spacing scale) instead of the old pixel-positioned overlay on a static poster image
  (`assets/vip/page_svip.webp`, now unused — kept in `assets/`, not deleted). Replaced the one-off
  hardcoded purple palette with theme tokens, the literal `✓`/`💎` characters with `Ionicons` and
  the app's `Coin` component, and added pressed-state feedback to every button. The VIP/SVIP page
  deliberately stays on its own dark "glam" palette (now the live `sunsetNight`, via `ForceDark`)
  rather than following the app's light background — a narrower, deliberate choice, not a full
  retheme to light, since only the SVIP-tab redesign was owner-approved this round. Moved the
  shared back/VIP·SVIP/help header out of `VipTab.tsx` (which drew its own, duplicating the one
  this file already drew for the SVIP tab) into `svip.tsx`, used by both tabs; `VipTab.tsx`'s own
  visual design (T1 benefit preview, T3 level carousel) is untouched — it's a separate, already
  owner-approved design (22 Nov 2026) outside this round's scope.

Verified: `npm run typecheck`, `npm run lint`, full `npm test` (157 tests) and `npm run build:web`
all pass. Not verified: a live, signed-in visual check of `/svip` in a browser — this sandbox has
no authenticated Supabase/Clerk session to render real VIP/SVIP data, so the layout was instead
checked by transcribing the original poster artwork pixel-by-pixel (including the "VIP/SVIP
Benefits" grid and "Upgrade to SVIP" CTA, which only existed as baked-in image text) against the
new JSX. Worth a real device/browser check before this is considered fully verified.

## 29 Dec 2026: full outage — Cloudflare proxy challenged 100% of traffic

The Cloudflare-in-front-of-zynalive.com migration (in progress since 10 Dec 2026) went live on
DNS for `zynalive.com`, `www`, `admin`, and the `*` wildcard (which covers `agency`/`reseller`
with no records of their own). Every one of those hosts came back with Cloudflare's "Just a
moment..." managed-challenge page (`cf-mitigated: challenge`) instead of the real site — all
four dashboards and the main site were down for every visitor, not just bots.

Checked the zone for an obvious single cause before reverting: security level was `medium` (not
"I'm Under Attack"), no custom WAF/firewall rules, Super Bot Fight Mode was its normal
`managed_challenge`-on-"definitely automated" default, SSL mode `full` with an active cert. Found
nothing that explains challenging *everyone*; didn't chase it further under outage pressure.

**Fix:** flipped the 7 DNS records for those hosts (root ×2, `www` ×2, `admin` ×1, wildcard ×2)
from proxied to DNS-only via the Cloudflare API, which routes them straight to Vercel again, same
as before the migration started. Confirmed all four dashboards + the main site serving normally
(`server: Vercel`, no challenge) within a minute of the change.

Also created a second login for the owner's own `OWNER_ADMIN` account (`kshahriyar888@gmail.com`),
a Supabase-Auth credential alongside the existing Clerk one — written directly into
`auth.users`/`auth.identities` since no tool/API in this environment can create a Supabase Auth
user for an account that already exists. Important limits on that login: it signs in and loads
the console fine (role checks there run through `requesting_user_id()`, which already supports
both issuers), but `refund-send`, `payouts-send`, `payments-reconcile`, `coins-checkout`,
`admin-create-staff-id`, `admin-reset-password`, `delete-account`, and the Didit/LiveKit/VIP
functions all call `requireUser()` (Clerk-only, deliberately not touched since several are
money-critical) and will reject it — those still need the Clerk login. There's also no
self-service way to change this password in-app (`internal_staff_password_reset` explicitly
refuses any `OWNER_ADMIN` target); changing it means writing a new hash directly to the database
again.

**Task #7 (Cloudflare in front of zynalive.com) is paused** pending a safer retry — behind a
feature-flag host or in a maintenance window, with Managed Challenge behavior against a real
browser confirmed first.

## 28 Dec 2026: owner's 10-item dashboard bug list

Ten problems the owner found across Staff, Owner, Agency and Reseller dashboards. All fixed
client-side or with a new migration, in order:

1. **Staff: owner-only money controls.** Withdrawal rate, automatic payouts, adding diamonds and
   approving refunds were gated only on `is_platform_admin()`, so any SUPER_ADMIN could touch
   them. `SettingsSection`, `AutoPayoutsCard`, `TopUpForm` and `RefundsSection` now check
   `isOwner` and hide/disable those controls for non-owners.
2. **Agency: host verification had no ID check.** `20261228160000_verify_zynalive_id_requires_id_check.sql`
   requires the latest `host_applications.id_status = 'Approved'` before `verify_zynalive_id`
   succeeds, for agency staff and platform admins alike.
3. **Owner: no button to grant the Withdrawals permission.** `AdminConsole.tsx`'s
   `ADMIN_PERMISSIONS`/`PERMISSION_LABELS` were missing `'withdrawals'`, even though the server
   category already existed (28 Dec, earlier the same day). Added both.
4. **Staff: "No withdrawals to review" instead of "No access."** `WithdrawalsSection` now checks
   `my_admin_permissions()` and shows a `disabled`/"No access" state when the Withdrawals
   permission is missing, instead of an empty-looking list indistinguishable from "none right
   now." `HostApplicationsSection` needed the identical fix for the Hosts permission, once its
   RLS read picked up that same gate (item 6, below) — same bug, a section this pass didn't
   originally touch.
5. **Owner, Staff: password reset rejected staff-ID accounts.** A staff account created through
   "Create staff ID" (17 Dec 2026) signs in through Supabase Auth, with a profile id like
   `su_...` that never matches Clerk's `user_...` format. `admin-reset-password` always PATCHed
   Clerk. Fixed in two parts: `internal_staff_password_reset()` now also returns `auth_user_id`;
   the function resets the matching system's password. Separately, the function itself could only
   verify a *caller's* Clerk token, so a Supabase-Auth SUPER_ADMIN got a 401 trying to reset
   someone else's password — added `requireStaffUser()` (`_shared/auth.ts`), which also accepts a
   Supabase Auth session and resolves it to `profiles.id` via `auth_user_id`, without touching
   `requireUser()` itself (shared by money-critical functions this change must not affect).
6. **Staff: admins without Hosts could still approve hosts.** `review_host_application` and the
   `host_applications` RLS read only checked `is_platform_admin()` — unlike `admin_set_host_status`,
   which the 26 Dec enforcement pass did cover. Fixed via `20261228180000_hosts_permission_on_review.sql`.
   A second path had the same gap: `verify_zynalive_id` (the user-card "Verify Zynalive ID"
   button, not the applications queue) skipped the permission check for platform admins entirely
   — fixed via `20261228190000_hosts_permission_on_verify_zynalive_id.sql`. Three confirm dialogs
   (`agency.tsx`, `ConsoleSections.tsx`, `UserDetailPages.tsx`) still said this is "with no ID
   check required," stale since item 2 made the ID check mandatory — copy updated.
7. **Owner, Staff: Reports/Withdrawals showed raw ids.** Both sections now embed
   `profiles(display_name, username, user_number)` via the existing FK and show a name + ID
   number. `reports` and `withdrawals` each have two FKs to `profiles`, so the embed must name
   the constraint explicitly (`!reports_target_user_id_fkey`, `!withdrawals_host_id_fkey`) or
   PostgREST rejects it as ambiguous (PGRST201) — caught by curling the live REST endpoint before
   and after, not just by the type check. The live `withdrawals.host_id` FK also turned out to
   point straight at `profiles`, not at `hosts` as the migration text describes — the schema had
   drifted from a direct edit at some point.
8. **Agency: duplicate menu items, empty Training.** `agencyNavGroups()` had 11 items across 4
   tabs, several pointing at the identical destination, plus a `Training` item that always showed
   "Not built yet." Collapsed to one item per tab; removed Training.
9. **Reseller: 5 of 6 menu items unbuilt.** `RESELLER_NAV` reduced to the one working Dashboard
   item.
10. **Reseller: unexplained 5,000-diamond hold.** The reserve itself was already enforced server
    side; added a one-line caption explaining it next to the stock card.

Also fixed in the same pass, found while verifying: `SecondFactorStep.test.tsx` was failing
against an unrelated earlier change (the login-lockout commit added a `useSupabase()`/`invokeFn()`
call to `sign-in.tsx` the test didn't mock).

11. **Login lockout (28 Dec 2026, same day it shipped) never actually engaged.**
    `login_attempt_reserve`/`login_attempt_release` were created in the `private` schema, but
    `loginLockout.ts` calls them through `adminClient().rpc(...)`, which PostgREST only resolves
    in the exposed `public` schema. Every real call failed ("Could not find the function
    public.login_attempt_reserve..."), caught and logged without throwing — so the 5-attempt
    lockout never engaged on any sign-in surface. Fails open, not closed: found while
    investigating an owner sign-in report (the real cause there was unrelated — a genuinely wrong
    password, fixable with the normal app's "Forgot password?", which the staff portals don't
    offer). Moved both functions to `public` (`20261228210000_login_attempt_lockout_schema_fix.sql`).
12. **Staff: a Supabase-Auth account could sign in but never clear staff two-step.** The stated
    gap from 17 Dec 2026 (`staff_second_factor_ok()` only reading Clerk's `sid` claim) was still
    live now that `staff_two_step.enforced` is on — a "Create staff ID" account could authenticate
    but then get refused by every console, forever, with no way to pass the second factor. Added
    `requesting_session_id()` (same `iss`-based branch as `requesting_user_id()`) and switched
    `staff_step_up_record`/`staff_second_factor_ok`/`staff_totp_status`/`staff_totp_verify`/
    `set_staff_two_step` to it (`20261228200000_staff_two_step_supabase_auth.sql`). Proved the new
    test fails against the unpatched functions before restoring the fix.
13. **Even with item 12 fixed, `StaffTwoStepGate` skipped itself entirely for a Supabase-Auth
    session.** It checked only Clerk's `useUser()`; `!user` was true for any Supabase-Auth account
    (no Clerk session at all), so the gate rendered the portal straight through — no code-entry
    screen ever appeared, so `staff_totp_verify()` could never be called and the step-up record
    could never get created. Added `useStaffAuthSession()` (`src/lib/staffAuth.ts`) and check it
    alongside Clerk's user. Confirmed the new test fails against the previous gate logic.

## 28 Dec 2026: admin-permission fixes, including the withdrawals gap

- `20261226234500_enforce_admin_permissions.sql` — written 26 Dec but never applied — is now live.
  It wires the owner-configurable `admin_permissions` system into the five categories it already
  covered (users, hosts, agencies, moderation, support): those RPCs and the `reports`/
  `support_tickets` RLS reads now check `has_admin_permission(category)`, not just
  `is_platform_admin()`. Existing SUPER_ADMINs were backfilled with all five, so nothing changed
  for them until the owner revokes one.
- `20261226235500_staff_login_alerts.sql` — also written 26 Dec, also never applied — is now live.
  `internal_record_staff_login()` (called from `id-sign-in` on every staff sign-in, previously
  failing silently) now records the login and alerts the owner of a sign-in from a new IP.
- **Withdrawals admin-permission gap (the owner's "same as Owner but NO withdrawals" requirement)**:
  `withdrawals`' SELECT RLS policy and the `mark_withdrawal_paid`/`review_withdrawal`/
  `retry_payout` RPCs gated only on `is_platform_admin()` — true for both OWNER_ADMIN and
  SUPER_ADMIN — so any platform admin, not just the owner, could read and act on withdrawals.
  Fixed via `20261228000000_withdrawals_admin_permission.sql`: added a sixth `withdrawals`
  permission category. Unlike the other five, it is **not** backfilled onto existing SUPER_ADMINs
  and **not** auto-granted on promotion — every admin starts, and stays, without withdrawals
  access until the owner explicitly grants it with `set_admin_permissions`. `admin_dashboard()`'s
  `payouts_due` figure is gated the same way. Covered by a new case in
  `supabase/tests/11_admin_permission_enforcement.sql`.

## 28 Dec 2026: recharge and withdrawal rates updated by the owner

- Recharge: Rs 2.6/diamond (was 2.5), 27 Dec 2026 — repriced all 15 PK `coin_packages` tiers,
  same price points and bulk-bonus structure, via `20261227220000_pk_recharge_rate_26.sql`.
- Withdrawal payout: `platform_settings.withdrawal.pkr_per_coin` = 1.5 (was 1.6), 28 Dec 2026,
  applied directly via `set_platform_setting` (a live setting, not a migration, per the existing
  convention). Host share of withdrawal value drops from 64% to 60%; the owner's share rises from
  16% to 20% (agency's 20% share is unaffected — `agency_pkr_per_coin` unchanged at 0.5).
  `value_pkr_per_coin` (2.5, the display value hosts see) was not changed by either update.
  See `docs/ECONOMY.md` "Live rates" and "Pakistan diamond packs" for the full numbers.

## 27 Dec 2026: agencies could poach another agency's host/staff (IDOR audit fix)

- `add_agency_member` let any agency's own admin/manager recruit *any* existing user into
  their agency's staff — including a user who was already a host or staff member of a
  *different* agency — just by knowing their id, with no consent check. It also silently
  changed the victim's `profiles.role` to `AGENCY_MEMBER`, and separately let a non-owner
  `manager` demote an existing `admin`-level member of their own agency (it only checked
  the *new* role, never the target's current one). Fixed in
  `20261227050000_agency_member_poaching_fix.sql`: unless the caller is a platform admin,
  the target must have no other agency tie (not already another agency's host, staff
  member, or owner), and only the agency's real owner (`agencies.manager_id`) may touch an
  existing `admin`-level member. Test: `supabase/tests/13_idor_audit.sql`.
- Full IDOR/broken-access-control audit report (what was tested and fixed, what was
  checked and is fine, what was only read, and what wasn't reached) is with the owner —
  not duplicated here to avoid drift. It also lists open questions for the owner
  (money/reseller admin-permission categories, `user_status` exposing restricted/minor
  status to any signed-in user, and whether agencies may add unaffiliated staff without
  consent at all).

## 26 Dec 2026: full file storage no longer blocks the APK download

- APK build 38 failed at the spare artifact upload ("Artifact storage quota has been hit"), which skipped the release and the public download. That step may now fail without stopping the build.

## 24 Dec 2026: orange download-only website

- New home page (Figma "B · Orange") with Download APK and iOS "coming soon"; orange theme and Poppins on every website page.
- "Open Zynalive" buttons and the signed-in redirect removed; the recharge page now ends with "Get the app".

## 24 Dec 2026: new orange Z logo

- App icon, Android adaptive icon, splash, loading screen, in-app logo, favicon, website logo and share image use the owner's new logo. `scripts/logo-from-canva.py` remakes them from `assets/logo-source.png`. The website updates on deploy; phone icons and splash need a new app build.

## 24 Dec 2026: automated checks repaired

- `package-lock.json` rebuilt so `npm ci` works; `overrides` hold `react-native-reanimated` 4.5.1 and `react-native-worklets` 0.10.1 (the Expo SDK 57 versions). Takes effect in the next app build.
- CI: Jest exits when tests finish (`--forceExit`, Clerk leaves ports open), Deno tests get `--allow-env`, the app job stops after 20 minutes.

## 24 Dec 2026: owner and admin console redesign ("C · Big tiles")

- Owner and admin consoles: top tabs (Home, People, Money, Live, Gifts, Safety, Team for the owner, Settings) replace the sidebar; new Home tiles; app purple/blue colours replace Golden Hour.
- New read-only RPC `admin_dashboard()` (migration `20261224010000_admin_dashboard.sql`; platform admins only). Apply it before deploying the website, or the tiles show an error.

## Unreleased — iOS App Store release setup (23 Dec)

- `expo-build-properties` `ios.enableSceneSupport` on: the `latest` EAS image uses Xcode 27, and an SDK 57 app
  built with it without this setting crashes at launch on iOS 27.
- Wallet on iPhone sells only through the App Store. Packs with no App Store product are hidden instead of
  opening Stripe checkout (Apple 3.1.1).
- New `.eas/workflows/release-ios.yml` (build and TestFlight) and `docs/APP_STORE.md` (setup, listing draft).

## 0.54.68 — X · Y · Z: free points on the native app, real diamonds stay on web (23 Dec)

- Owner asked to fix the X · Y · Z real-money game before the next store submission, after
  `docs/APPLE_POLICY.md`/`docs/GOOGLE_POLICY.md` flagged it as breaking App Store 5.3.3/5.3.4 and
  Google Play's real-money gaming policy (no licence, no geo-block, documented cash-out route).
  Chosen fix: gate real diamonds out of store builds only — web keeps real-diamond staking, since
  store policies don't apply there.
- `src/lib/xyz.ts`'s new `XYZ_CURRENCY` (`Platform.OS === 'web' ? 'diamonds' : 'points'`) decides
  per build. `xyz_bet()` takes a `p_currency` and plays the free, non-withdrawable
  `xyz_players.points` balance (the original 5 Nov 2026 mechanic) on native, the real wallet on web;
  `xyz_settle()`/`xyz_state()` handle both currencies in the same round
  (`20261223010000_xyz_points_on_native.sql`, applied to the live database).
- `XyzGame.tsx`/`GameCenterSheet.tsx` show "Points"/a sparkle icon (not "Diamonds"/the diamond icon)
  and drop the tap-to-recharge wallet link on native, so the native UI doesn't look like it's using
  real money. `docs/ECONOMY.md` updated to describe the split.
- Verified: typecheck, lint, `CI=true npx jest` (155/155, one test's expectation updated for the new
  native/points default) all pass.

## 0.54.67 — Zynalive ID sign-in wired into the agency/reseller portals (23 Dec)

- Owner asked to wire "Zynalive ID" sign-in into the admin, owner, agency and reseller portals'
  dashboards. The server (`id-sign-in` Edge Function, `internal_id_sign_in_lookup`) already allows
  ID + password sign-in for agency/reseller staff until they confirm two-step verification, and
  always refuses it for admin/owner (OWNER_ADMIN/SUPER_ADMIN get a staff password directly, so ID
  sign-in there would only ever skip the mandatory second factor) — only the client was missing the
  option.
- `src/app/(auth)/id-login.tsx`: the portal gate now only redirects admin./h1. straight to the email
  sign-in (where ID sign-in is always a dead end); agency./reseller. render the ID-login form, with
  a "Sign in with email instead" link back.
- `src/components/StaffSignIn.tsx`: added a "Sign in with Zynalive ID instead" link, shown only on
  the agency and reseller portals.
- Landing on `/` after either sign-in path already resolves to the right console via
  `subdomainHome()` (`src/app/_layout.tsx`) — no routing changes needed there.
- Verified: typecheck/lint/tests clean, and checked the actual rendered web build on spoofed
  agency/reseller/admin/owner hostnames (the link shows only where the server allows it, and
  admin's `/id-login` redirects straight back to `/sign-in` as intended).

## 0.54.66 — Admin/owner console: Golden Hour, replacing Neon command (23 Dec)

- Owner asked to extend Golden Hour (0.54.65, below) to the admin console (admin.zynalive.com) and
  owner console (h1.zynalive.com), confirmed to mean *replacing* their existing "Neon command" look
  (the owner's own pick from a dedicated 17 Dec round for the owner console), not adding to it.
- The `ForceAuthTheme` context (login flow only) is renamed `ForceGoldenHour` and now also wraps the
  admin and owner console routes (`src/app/admin/`, `src/app/owner/`, including their 4 user-detail
  pages each) — same mechanism as the login flow, one palette switch, no component code touched:
  `AdminConsole.tsx` and `UserDetailPages.tsx` already read every colour from theme tokens.
- Retired `ForceOwnerTheme`/`ownerPalette` (the old "always Neon" pin) since nothing sets it anymore.
- Verified: typecheck/lint/tests clean, and checked the actual rendered web build.

## 0.54.65 — Login flow and loading state: Golden Hour (23 Dec)

- Owner asked to redesign "the whole login pages" (and, in a follow-up, the loading pages too).
  Per the design rule, built 3 options each for the Welcome screen (the front door of the signed-out
  flow) and the generic loading state in Figma (`https://www.figma.com/design/vNaGA2SsSFge3FMKFP3oiI`)
  — Frosted Command, Golden Hour, Neon Command — and the owner picked **Golden Hour** for both: warm
  cream pages, white cards, a coral-to-orange gradient CTA.
- This is the existing `sunset` palette (built and contrast-checked for the 16 Dec "Full app redesign"
  round) applied to the signed-out auth flow specifically, regardless of the rest of the app's own
  theme preset (`ios-glass`) or dark-mode setting — a new `ForceAuthTheme` context in `src/lib/theme.ts`
  (same pattern as `ForceDark`/`ForceOwnerTheme`), applied once in `src/app/(auth)/_layout.tsx` so every
  screen (welcome, sign-in, phone, Zynalive ID, sign-up, forgot-password, complete-sign-up) picks it up
  automatically — no screen code changed, since they already pull every colour from theme tokens.
  Staff portals (admin./agency./reseller.zynalive.com, routed through the same `sign-in.tsx`) keep
  their own look: the redesign was never shown for those.
- `StateView`'s generic loading state (used across every data-backed screen, architecture §09) changed
  from a plain spinner to a themed skeleton card (avatar + header lines + body lines, shimmering) plus
  a "Loading…" caption — a new `Shimmer` motion primitive (`src/components/Motion.tsx`, respects Reduce
  Motion like every other motion helper here). Colours come from `c.surfaceRaised`/`c.violetSurface`,
  so it automatically renders in Golden Hour on the auth flow and in whatever palette is active
  elsewhere, same as every other themed component.
- Verified: typecheck/lint/tests clean (added a loading-state test to `StateView.test.tsx`), and
  checked the actual rendered web build (welcome, sign-in, phone screens) against the chosen mockup.

## 0.54.64 — phone-otp: use the official Vonage SDK instead of raw fetch (23 Dec)

- Owner asked to install `@vonage/server-sdk` and `@vonage/messages`. The Supabase Edge Function
  (Deno) has no `package.json` to install into — Deno resolves npm packages directly via `npm:`
  specifiers, same as the existing `npm:@upstash/redis@1` import. Added
  `npm:@vonage/server-sdk@3.32.0` to `phone-otp/index.ts`, replacing its two hand-rolled `fetch()`
  calls to `api.nexmo.com` with `vonage.verify.start(...)`/`.check(...)`. Same classic Verify v1 API,
  same status codes, same request_id/phone HMAC binding from 0.54.62 — this only changes how the
  HTTP calls are made. `@vonage/messages` wasn't added: nothing in this function sends WhatsApp/SMS
  messages directly, that package would sit unused.
- Verified before trusting it: pulled the SDK's actual source from npm/GitHub to confirm method
  signatures and status-code meanings (not from memory); confirmed with a stubbed-fetch test that it
  sends HTTP Basic auth + a JSON body to `/verify/json` and `/verify/check/json` (not the classic
  REST API's form-encoded style, but still Vonage's own endpoints) and parses `status`/`requestId`
  back correctly for `sent`, `in_progress`, `wrong_code`, `too_many_tries` and `approved`; `deno
  check` and `deno test` on the real function. Deployed as `phone-otp` v18, then called it live
  (temporarily allowing this sandbox to reach the project's own Edge Function URL) with a malformed
  phone and an unassignable-but-valid one — both returned the correct clean 400s, the second only
  reachable by a real round trip to Vonage with the real production secret, confirming the Basic
  auth/JSON format Vonage actually accepts it. No error logs from either call. A real SMS send/verify
  from an actual phone is still unverified.

## 0.54.63 — Gift animation clips are now actually served (23 Dec)

- Deployed `zynalive-api` with the `/v1/public/animations/:category` and
  `/media/animations/:category/:id` endpoints added back on 20 Dec (`workers/api`'s code had been
  ready and tested since then, but the Worker itself was stale). Confirmed live:
  `GET /v1/public/animations/gift` returns `200 []` — empty because no clips have been uploaded to
  R2 yet, not because anything's broken. See `docs/CLOUDFLARE_MIGRATION.md`.

## 0.54.62 — Security fix: phone-otp didn't bind request_id to phone (22 Dec)

- Found a few hours after shipping 0.54.61 (Vonage phone sign-in): Vonage's `verify/check` response,
  unlike Didit's, doesn't echo back which phone number a `request_id` was for. `verify` trusted the
  client-supplied `phone` on its own, so a caller could get a sign-in ticket for any phone number by
  requesting a code for their own number and resubmitting that code's `request_id` with the victim's
  `phone`. `send` now returns an HMAC-signed token (`request_id` + `phone` + expiry, keyed on the
  service-role key) instead of the raw `request_id`; `verify` only accepts a token that was signed for
  the exact phone it's checking. Deployed as `phone-otp` v17. See `docs/SECURITY.md`.

## 0.54.61 — Phone sign-in: Vonage Verify replaces Clerk SMS (22 Dec)

- Owner ("use Vonage for phone OTP", full replacement everywhere): phone sign-in/sign-up no longer
  uses Clerk's built-in SMS. Codes are sent and checked by Vonage Verify (classic API, API key +
  secret) through a recreated `phone-otp` Edge Function — the same find-or-create-Clerk-account +
  one-minute sign-in-ticket pattern the Didit-based version used before it was reverted on 10 Dec
  (`internal_user_sign_in_check`, staff/restricted/2FA accounts refused a ticket, as in `id-sign-in`).
  `src/app/(auth)/phone.tsx` now calls the function and redeems the ticket with
  `signIn.create({ strategy: 'ticket' })` instead of Clerk's `phone_code` first factor (no more
  `signUp` flow or `/complete-sign-up` redirect for phone — the account is created server-side,
  already verified, in one step). `supabase/functions/_shared/phone_otp.ts` rewritten for Vonage's
  status codes (unit-tested in `phone_otp_test.ts`).
- Needs `VONAGE_API_KEY` and `VONAGE_API_SECRET` in Supabase secrets (owner adds these — a funded
  Vonage account, Verify sends are billed per attempt) and `CLERK_SECRET_KEY` (already present).
- Docs: `docs/API.md` (`phone-otp` entry), `docs/SECURITY.md` (Phone sign-in section).

## 0.54.60 — Explicit "Payment failed" state on Buy Diamonds (22 Dec)

- A 10,000-concurrent-payment load test against the real `internal_credit_payment()` RPC (local
  Postgres, Supabase branching isn't on this plan) confirmed the row-lock prevents any double-credit
  even under a simulated webhook-retry storm — no code change needed there.
- Comparing the wallet screen's buy flow against a reference tap→spinner→success/fail diagram found
  one real gap: when starting checkout itself fails (network, rate limit, invalid package), the user
  only saw a native `Alert` and landed back on the picker with no visible terminal state. Added the
  missing "✕ Payment failed" step-3 screen (red `close-circle`, the error detail, a "Try again"
  button that resets to the picker) alongside the existing waiting-spinner and green-checkmark states
  in `src/app/wallet.tsx`. No charge happens on this path — `startCoinCheckout` throwing means the
  Stripe session was never created.

## 0.54.59 — Shared `LargeTitleHeader` component (21 Dec)

- Owner picked Option A ("static large title") from 3 Figma nav-bar/large-title mockups built with
  the `ui-ux-pro-max` skill, after a sweep of `src/components/ui.tsx` found it already covers almost
  every other iOS-kit component pattern (grouped-list rows, segmented control, bottom sheet, glass
  buttons/cards) except a shared screen header. Added `LargeTitleHeader` (bold title + up to 2 round
  glass action buttons, plus an optional `onBack` for pushed screens) and rolled it out to the 5 main
  screens' own headers: Settings (previously relied on the native stack header — now has its own, and
  `settings` is `headerShown: false` in `_layout.tsx`), Party (its "Start a party" text button became
  an icon action), Messages (its ad-hoc back-button-that-switches-tabs became `onBack`), and Me/Profile
  (its hand-rolled title+gear row now uses the shared component, via `titleColor`/action `color`/`bg`
  overrides so its separate "Neon dark" palette, picked 10 Dec 2026, is unchanged), and Home (owner
  confirmed redesigning it too): dropped the curved neon masthead and the "Zynalive" wordmark for the
  same plain "Home" large title, with search and the live-notifications bell (`LiveBell`, which needed
  a new `trailing` slot on `LargeTitleHeader` since it carries its own badge count and sheet) as header
  actions, and the search box moved to a row under the title instead of replacing it when open.

## 0.54.58 — Whole app: iOS Liquid Glass theme (21 Dec)

- Owner picked "Option C — iOS Liquid Glass" from 3 Figma directions (Home + tab bar, then
  extended to Party, Create, Messages, Profile, Settings): a dark purple-to-blue-to-teal diagonal
  backdrop behind frosted, hairline-edged glass cards. Added a new `ios-glass` theme preset
  (`src/lib/theme.ts`) and made it Zynalive's default (`brands/zynalive/brand.json`), reusing the
  existing Aurora glass kit and `Screen`/`SkyBackground`/`Card`/`TabBarGlass` components — no screen
  code changed, since every screen already paints its background and cards from theme tokens.
  Backdrop gradient stops were chosen dark enough that white text still passes 4.5:1 contrast once a
  glass card's translucent fill sits on top of them (checked by a new theme test). Live rooms keep
  the Aurora dark palette, unchanged. No `alt` palette, so Settings → Dark mode has nothing to
  switch to on this preset — same as Aurora/Midnight/Neon before it.

## 0.54.57 — Fix nested `<h1>` on the Welcome screen (21 Dec)

- Found while testing the sign-in flow in a real browser: `(auth)/welcome.tsx` wrapped `<Wordmark/>`
  in a `<View accessibilityRole="header" accessibilityLabel={brand.name}>` — but `Wordmark` already
  sets its own `accessibilityRole="header"`, so react-native-web rendered two nested `<h1>`
  elements with the same label. Invalid HTML (`<h1>` cannot contain another heading), logged as a
  dev-only React warning ("will cause a hydration error") on every load of `/welcome`. Removed the
  redundant wrapping `View`; `Wordmark` already provides the one heading. No visual change.

## 0.54.56 — Confirm dialog gets a bento-glow icon, and goes cross-platform (20 Dec)

- Owner reviewed 3 visual-style options for the "Sign out" confirm (frosted glass gem, floating
  halo orb, bento glow) and picked **Option 3 — Bento Glow**: a rounded-square icon tile with a
  soft colored glow behind it, above the title.
- `src/lib/confirm.ts`: `ConfirmRequest`/`requestConfirm` gained an optional `icon: { name, tint }`
  (Ionicons name + tint color). `src/components/ConfirmHost.tsx` renders it as a bento tile (glow
  faked with two layered translucent circles — RN has no CSS blur filter) above the title, and
  widens the Cancel/action buttons to fill the row when an icon is present, matching the mockup.
- Native (`src/lib/alert.ts`) previously used `RNAlert.alert` for `confirmAction`, so iOS/Android
  still showed the plain OS box even after 0.54.55 fixed it on web. `confirmAction` now calls the
  same `requestConfirm()` on both platforms — only the general-purpose `Alert.alert` (arbitrary
  multi-button alerts) stays on `RNAlert.alert` natively.
- Wired the new icon onto the two "Sign out" confirmations (`src/app/settings.tsx`,
  `src/components/admin/ConsoleTopNav.tsx` — the latter also switched from a raw `Alert.alert` call
  to `confirmAction` for consistency). Other destructive confirmations (end stream, leave party,
  delete video, etc.) still use the plain card from 0.54.55 — icon not yet picked for those, left
  for a follow-up once the owner says whether/which ones should get one.
- Added test coverage in `src/lib/__tests__/confirm.test.ts` for the icon passing through on both
  the web and native `confirmAction`.

## 0.54.55 — In-app confirm dialog on web, replacing the bare OS box (20 Dec)

- Owner flagged a screenshot: tapping "Sign out" (and every other destructive confirmation — end
  live, delete chat, block/kick, clean cache, etc.) on the website showed the browser's own
  unstyled `window.confirm()` box, not something that looked like the app. Root cause:
  `src/lib/alert.web.ts` used `window.confirm()` as React Native's `Alert.alert` is a no-op on web.
  All ~17 call sites across the app go through the same `Alert`/`confirmAction` helper, so the fix
  is in one place.
- New `src/lib/confirm.ts` (pub-sub, mirrors `notice.ts`) + `<ConfirmHost/>`
  (`src/components/ConfirmHost.tsx`, mounted in `src/app/_layout.tsx` next to `<NoticeHost/>`):
  a themed modal dialog (same `useTheme()` tokens as `NoticeHost`/`ChoiceSheet` — `c.surfaceRaised`,
  `c.glassEdge`, `c.danger`, `c.primary`) with a scrim, title/message, and Cancel + action buttons
  (stacked when there are more than two). `alert.web.ts` now calls `requestConfirm()` instead of
  `window.confirm()`; the public `Alert.alert`/`confirmAction` signature is unchanged, so every
  existing call site is fixed without edits. Native (`alert.ts`) is unaffected — it already used
  React Native's real `Alert.alert`.
- Added `src/lib/__tests__/confirm.test.ts`.

## 0.54.54 — Runtime-served gift animation clips via Cloudflare (20 Dec)

- Owner shared a motion-platform plan (Lottie pipeline → Cloudflare R2/Workers → app playback,
  28 animation categories across App UI, Live Room and Status/Rewards). Scoped to what's actually
  buildable today: gifts only (the one category with a real consumer), served at runtime from
  Cloudflare rather than bundled into the app — reusing the existing `zynalive-media` R2 bucket
  and `zynalive-api` Worker, not new infrastructure. The other 27 categories stay on the diagram
  until they have their own screens and content.
- **Worker (`workers/api`):** two new public, cached endpoints — `GET /v1/public/animations/:category`
  (lists clip ids + R2 etags) and `GET /media/animations/:category/:id` (serves one clip,
  immutably cached under its own etag). No upload endpoint — clips go into R2 directly with
  `wrangler r2 object put` (see `docs/CLOUDFLARE_MIGRATION.md`); building staff auth for uploads
  was skipped as out of scope for this change (Phase 4 hasn't started). New `animationSlug`
  validator + its tests; `cd workers/api && npm run typecheck && npm test && npx wrangler deploy
  --dry-run` all pass (bundle unchanged at ~26 KB gzip). **Not deployed yet** — needs `npm run
  deploy` from `workers/api` before the app can actually reach these routes.
- **App:** replaced yesterday's static, always-empty `GIFT_ANIMATIONS` map with
  `useGiftAnimations()` (`src/lib/giftAnimations.ts`) — fetches the gift catalog from the new
  Worker endpoint once, cached like `gift-catalog`/`frame-catalog` (`src/lib/hooks.ts`). `GiftIcon`
  now takes a resolved `animationUrl` instead of looking the map up itself, so the ~70 static
  icons in the gift picker grid stay hook-free; `BigGiftBurst` and the combo toasts
  (`GiftSheet.tsx`) resolve and pass it. New `EXPO_PUBLIC_CF_API_URL` env var (blank is a safe
  no-op — gifts just show their static picture, exactly like before this change).
- Still nothing to see yet: no clips exist in R2, and the Worker isn't redeployed. Once both are
  done, a gift with a clip shows it automatically — no further app change needed.
- `npx tsc --noEmit`, `npx expo lint`, `npm test -- --watchAll=false`, `npm run check:duplicates`,
  `npm run build:web` all pass.

## 0.54.53 — Lottie plumbing for animated gift effects (19 Dec)

- Owner asked for `/3dviz-pro-max`-style animated gifts. No tool here can actually author a
  transparent-background animated clip (Canva's video tool makes AI narrative footage with real
  backgrounds, not sprite loops; there's no Lottie-authoring tool available) — owner chose to add
  `lottie-react-native` now and supply the actual `.json` clips separately later.
- Added `lottie-react-native` (`7.5.2`) and its web peer `@lottiefiles/dotlottie-react` (`0.13.5`,
  the version its peer range actually allows). **This is native code — Expo Go can no longer run
  this app; it needs a development build** (`npx expo run:ios|android`, or
  `eas build --profile development`) per the project's own rule on adding native dependencies.
- `src/lib/giftAnimations.ts`: new `GIFT_ANIMATIONS` map, keyed the same as `GIFT_IMAGES` — empty
  for now. Add an entry only once a gift's real `.json` clip is committed under
  `assets/gifts/animations/`; nothing else needs to change when one is added.
- `src/components/GiftLottie.tsx`: new — loads `lottie-react-native` on demand (same lazy pattern
  as `LiveLazy` for LiveKit, so it isn't pulled into the app's startup bundle), freezes on its
  first frame under Reduce Motion instead of looping.
- `src/components/GiftIcon.tsx`: new optional `animate` prop — when true and the gift has an entry
  in `GIFT_ANIMATIONS`, plays the clip instead of the static picture; falls back to the existing
  static image otherwise. Wired into the two places gift motion actually matters —
  `BigGiftBurst` (the full-screen big-gift moment) and the stacked combo toasts in
  `GiftSheet.tsx` — not the gift picker grid, so scrolling it never runs dozens of clips at once.
- Until real clips are added to `GIFT_ANIMATIONS`, both spots behave exactly as before (static
  picture) — this change is pure plumbing with no visible effect yet.
- `npx tsc --noEmit`, `npx expo lint`, `npm test -- --watchAll=false`, `npm run check:duplicates`,
  `npm run build:web` all pass. `npx expo install` itself couldn't run (the proxy blocks
  `api.expo.dev`/`reactnative.directory`, which it checks first) — installed with plain `npm
  install` at the version lottie-react-native's own peer range requires instead.

## 0.54.52 — Dashboard consoles: Option 2 "Soft gradient cards" built (19 Dec)

- Owner picked Option 2 ("Soft gradient cards — refined glass") from the 3-option round in 0.54.50,
  for all four management consoles (Owner, Admin, Agency, Reseller). Each console now gets its own
  accent gradient instead of sharing one look:
  - New `ConsoleRole` type and `ROLE_ACCENT` map in `src/components/admin/Dashboard.tsx` — owner
    violet, admin cyan, agency gold, reseller emerald.
  - New `AdminBackdrop({role})` wrapper (replaces the bare `GlowBackdrop` on all four console
    screens) tints the ambient backdrop blobs with the console's own gradient.
    `GlowBackdrop` itself (`src/components/ui.tsx`) now takes an optional `tint` prop, defaulting
    to its old owner-palette colors when omitted — `StaffSignIn.tsx`'s existing no-args call is
    unaffected.
  - `BriefingHero`, `KpiStrip`, `KpiChipRow` and `MobileBriefing` all take an optional `role` prop
    (default `'owner'` for backward compatibility) and render a role-tinted gradient overlay
    instead of the old flat glass cards — a shared `KpiCard` helper now backs both the KPI strip
    and the chip row.
  - `AdminConsole.tsx` (covers Owner and Admin via its `variant` prop), `agency.tsx` and
    `reseller-center.tsx` all pass their console's role through to every one of these.
- `npx tsc --noEmit`, `npx expo lint`, `npm test -- --watchAll=false`, `npm run check:duplicates`,
  `npm run build:web` all pass.

## 0.54.51 — 3D-style asset samples for review: gifts, frames, mascot, badges (19 Dec)

- Owner asked for new pre-rendered 3D-style image assets (same glossy teal/gold render approach as
  the existing `Object3DButton` gift/chat icons — no new 3D engine, no new dependencies). Generated
  one sample per category to check the style direction before producing full sets:
  - `docs/design/3d-assets-review/sample-gift-rocket.png` — a new virtual gift icon.
  - `docs/design/3d-assets-review/sample-avatar-frame.png` — a VIP-style profile picture frame.
  - `docs/design/3d-assets-review/sample-mascot.png` — a brand mascot character concept.
  - `docs/design/3d-assets-review/sample-badge.png` — an achievement/level badge.
  - Review-only — not wired into the app. Waiting on the owner to approve the style (or ask for a
    different one) before producing full sets and committing them under `assets/ui/`.

## 0.54.50 — Dashboard consoles: 3 fresh visual-style options (19 Dec)

- Owner asked for a fresh visual-style pass across all 4 management dashboards (Owner, Admin,
  Agency, Reseller — currently the "frosted glass over soft coral glow" look from 17 Dec). Built 3
  options in Canva, per the design-review rule — no app code changed:
  - **Option 1 — Monochrome command deck.** Flat graphite surfaces, hairline borders instead of
    glass blur, one accent color per role used sparingly. Dense, serious-ops-tool feel; lighter to
    render.
  - **Option 2 — Soft gradient cards (refined glass).** Evolves the current glass look instead of
    replacing it — softer rounded cards with a per-role gradient tint. Least disruptive to re-learn.
  - **Option 3 — Bento grid.** Bold asymmetric tile grid, icon-only collapsed sidebar, strong
    typography. Biggest layout change, highest visual impact.
  - `docs/design/dashboards/dashboard-consoles-style-options.png` — the 3-option comparison image.
  - Waiting on the owner to pick one before anything is built — would apply across
    `src/components/admin/Dashboard.tsx` and the console sections it shares with all 4 roles.

## 0.54.49 — Replaced with the owner's actual pick: onboarding Option 1, "Staggered cascade" (19 Dec)

- A parallel run of this session (from a worker restart) had built and shipped Option 3 ("Cinematic
  ambient background") on the Welcome screen without the owner having actually picked it. The owner
  confirmed afterwards they meant **Option 1**, so Option 3 is fully reverted here: `AmbientDrift`,
  `Reveal`, `GlassPanel` wrapping, `ForceDark`, and the `Drift`/`Burst` primitives are gone from
  `src/app/(auth)/welcome.tsx` / `src/components/Motion.tsx` (neither primitive was used anywhere
  else). The Welcome screen is back to its previous layout.
- **Option 1 built on top of that:** same layout, richer timed entrance motion. The logo/wordmark
  still fade+float in first; now each sign-in pill rises in individually with a soft spring bounce,
  staggered ~60ms apart, instead of the whole button list fading in together. New reusable
  `RiseIn` primitive in `src/components/Motion.tsx` (vertical spring entrance, pairs with the
  existing `stagger()` helper; Reduce-Motion aware like the rest of the file).
- Scope: the Welcome screen only (the entry point of the first-launch flow) — sign-up/sign-in/
  birthday screens are unchanged.
- `npx tsc --noEmit`, `npx expo lint`, `npm test`, `npm run build:web`, `npm run check:duplicates`
  all pass.

## 0.54.47 — Onboarding flow/animation: 3 redesign options (19 Dec)

- Owner asked for the first-launch/onboarding flow (Welcome → sign-up/sign-in → birthday) to be
  redesigned "with flow and animation." Built 3 options in Canva, per the design-review rule — no
  app code changed:
  - **Option 1 — Staggered cascade (low-risk polish).** Same layout, richer timed entrance motion
    on top of the app's existing `FadeIn`/`Float`/stagger helpers (`src/components/Motion.tsx`).
  - **Option 2 — Guided swipe carousel.** 3 new intro slides before sign-in, each making one promise
    (go live / earn gifts / chat live), with progress dots and a parallax slide transition.
  - **Option 3 — Cinematic ambient background.** A looping ambient gradient behind a frosted glass
    card that expands to reveal sign-in, with a glow-ripple button press. Most distinctive, needs a
    Reduce Motion fallback.
  - `docs/design/onboarding/onboarding-flow-animation-options.png` — the 3-option comparison image.
  - Waiting on the owner to pick one before anything is built.

## 0.54.46 — Owner picked: profile bar Option 1, user-detail Option 1 (19 Dec)

- **Profile Follow/Chat/Gift bar → Option 1 "Glass bar".** `src/app/user/[id].tsx`: the bar is now a
  translucent frosted panel (matching the app's glass surfaces) instead of the old solid navy bar;
  the Follow pill uses the app's own purple neon gradient instead of navy/gold; Chat and Gift are
  now flat icon-glyph buttons with text labels (`GlassBarAction`) instead of the floating 3D renders
  (`Object3DButton`, no longer used on this screen — it's still used elsewhere, e.g. live/party
  rooms and the PK dock, unaffected by this change).
- **Users → user-detail card → Option 1 "One page per area".** Split the old in-place
  `UserDetailCard` panel into 4 routed pages (Overview, Moderation actions, Owner controls, History),
  hub-and-spoke, each with its own back button. New `src/components/admin/UserDetailPages.tsx` plus
  8 thin route wrappers under `src/app/{owner,admin}/users/[id]/`, all behind the same
  `StaffTwoStepGate` the console itself uses. See `docs/OWNER_DASHBOARD_SPEC.md`.
- `npx tsc --noEmit`, `npx expo lint`, `npm test` (148 passed), `npm run build:web`,
  `npm run check:duplicates` all pass. Both built from the owner's picks on the two pending Canva/
  Figma option rounds — no further design decisions pending from either round.

## 0.54.45 — Profile Follow/Chat/Gift bar: 3 redesign options (19 Dec)

- Owner asked to change the public profile screen's bottom Follow/Chat/Gift action bar (`src/app/user/[id].tsx`); picked all four change categories offered (colors/style, shape/layout, chat icon, split into pages) and then said Canva is the better tool for this design work, so this round was built there instead of Figma.
- Built 3 options in Canva (design `DAHeIPgeoBI`): **Option 1** "Glass bar" — translucent frosted dark-glass bar, purple-gradient Follow pill, flat vector icons with text labels; **Option 2** "Compact icon rail" — denser, smaller gold-rimmed navy Follow pill, icon-only Chat/Gift circles (no labels), room for a future 4th action; **Option 3** "Bold gradient bar" — bolder navy/gold, wider glowing Follow pill, larger gold-ringed Chat/Gift circles.
- None recommended, per `AGENTS.md`. See `docs/design/profile/follow-chat-gift-bar-options.png`. **Canva + docs only — no app code changed.**

## 0.54.44 — User detail card: 3 page-split options (19 Dec)

- Owner asked to split the Users → user-detail card (Overview, moderation actions, owner controls, history — currently one in-place panel) into separate pages. Scope is this card only, not the console's other sections.
- Built 3 navigation-structure options in Figma, same dark glassy skin as the live console: **Option 1** one page per area (4 pages, hub-and-spoke); **Option 2** one page, segmented Overview/Actions/History tabs (reuses the `MobileBriefing` tab pattern); **Option 3** Overview page with actions inline plus Owner controls and History as separate pages.
- None recommended, per `AGENTS.md`. See `docs/OWNER_DASHBOARD_SPEC.md`. **Figma + docs only — no app code changed.**

## 0.54.43 — Mobile dashboard: Option B built for all four consoles (18 Dec)

- Owner picked Option B, uniform across owner/admin/agency/reseller, after the three-option Figma round.
- Added `KpiChipRow` (horizontal-scroll KPI chips) and `MobileBriefing` (segmented Overview/Queue/Health tabs, defaulting to Queue) to `src/components/admin/Dashboard.tsx`.
- Owner/admin's `BriefingSection` now branches on the existing wide/phone width check: wide unchanged, phones get `MobileBriefing`.
- Agency's "Dashboard" tab is reachable on phones now (added to the tab row, now the default tab everywhere); phones get `MobileBriefing` without a Health tab (agency has no health check).
- Reseller's KPI strip is no longer wide-only; phones get `KpiChipRow` above the existing stock/send/history screen.
- Same real data as before, no new queries. `npx tsc --noEmit`, `npx expo lint`, `npm run check:duplicates` all pass. Not yet visually checked in a browser (no Clerk/Supabase credentials in this container). See `docs/OWNER_DASHBOARD_SPEC.md`.

## 0.54.42 — Glassy kit: reusable Figma component library (18 Dec)

- Owner asked for a reusable Figma component before finalizing the mobile dashboard options: "Figma glassy kit component."
- Built in Figma (`gUWlwa3yNKt4yH2JiY56hI`, new page "Glassy kit — components"): a `Glass Kit Color` variable collection (Dark/Light modes, matching `theme.ts`'s `neon`/`sunset` exactly) plus three component sets — **Glass Panel** (base frosted container, blur 46, 1px border), **KPI Chip** (value + label), **Queue Row** (severity bar + title/detail + tag, 8 variants across Theme × Severity). All fills/strokes bound to the color variables, not hardcoded.
- Added a **Showcase — Glassy kit** frame with real component instances placed on the actual dark/light page backgrounds, since a raw component-set node always renders on Figma's flat grey "shelf" background in the editor and in exports, which hid the translucency.
- Owner asked to change the background colour of the glass surface itself: it's now a translucent 3-stop gradient using the app's real brand gradient tokens (`neon` purple for Dark, `sunset` coral for Light) instead of a flat tint, at the same translucency as before.
- The gradient made Queue Row's severity tag hard to read against similarly-coloured parts of the gradient; fixed with a solid scrim pill behind the tag text.
- See `docs/OWNER_DASHBOARD_SPEC.md` for the full breakdown. No app code changed — Figma + docs only.

## 0.54.41 — Mobile dashboard: 3 Figma design options, not built yet (18 Dec)

- Owner asked to redesign the dashboards for mobile. Option B's content already reaches phones on owner/admin, but unmodified from the web layout; agency/reseller's dashboard content is wide/web-only today, so phones there show none of it.
- Built three phone-width (390px) options in Figma (`gUWlwa3yNKt4yH2JiY56hI`, page "Mobile dashboards: 3 design options (A/B/C)"), 12 frames: **A** stacked cards with a 2×2 KPI grid and big 72px tap targets, **B** segmented tabs (Overview/Queue/Health) with a horizontal-scroll KPI chip row, **C** a priority feed — one hero number, inline KPI badges, a single dense ranked list. See `docs/OWNER_DASHBOARD_SPEC.md` for the write-up and composite image.
- Same real data as the web build (no new fields invented); no recommendation made, no app code changed — per `AGENTS.md`'s redesign rule, waits on the owner's pick.

## 0.54.40 — Dashboard home page: Option B built for all four consoles (18 Dec)

- Owner picked **Option B** (action/queue-first) from the three Figma options below, for owner, admin, agency and reseller alike.
- **Owner/admin** (`src/components/admin/Dashboard.tsx`, `AdminConsole.tsx`): this is a re-layout, not new plumbing — `BriefingSection` already had real KPIs, a 6-queue `DecisionList` and `HealthCard`; the 0.54.39 note below calling the dashboard home page "never built" was wrong for owner/admin specifically. `KpiRow` (big tiles) → `KpiStrip` (slim inline row); `DecisionList` now ranks its 6 queues by a fixed severity rule (Withdrawals/Reports = high, Refunds/Host applications/Support = medium, AI proposals = low, all `ok` when empty, a default the owner can change) instead of a fixed order, with a severity-colored bar per row. `BriefingHero` and `HealthCard` are kept, unchanged, below the queue. **This reaches phones too** — `BriefingSection` renders the same on narrow and wide, only the surrounding nav chrome differs.
- **Agency** (`src/app/agency.tsx`, wide/web only — phones keep the existing Make Money/Manage/Data chips): new "Dashboard" tab — a `KpiStrip` (Hosts, Live now, Verified, Commission when visible) and an `ActionQueue` built only from real counts (host applications in review, unverified active hosts); no "pending withdrawals" row, since agency has no real count field for that. A "Top hosts by earnings" list relies on `agency_portal`'s RPC already returning `earnings_lifetime: null` per host for the `agent` role, so it naturally stays empty for agents (no extra client gate needed). Also fixes the "Dashboard" nav item sharing `sections: ['Make Money']` with three other items (would have highlighted all four together) — it now has its own `['Dashboard']` section. Pure data-shaping logic moved to `src/lib/agencyDashboard.ts` (Clerk-free, unit-tested), same pattern as `ConsoleTopNav`.
- **Reseller** (`src/app/reseller-center.tsx`, wide/web only): a `KpiStrip` (Stock, Sent today, Sent this week) above the existing stock/send/history screen; "sent" figures come from the same transfer history shown below, not a new query. No action queue added — the transfer history already plays that role. Pure logic in `src/lib/resellerDashboard.ts` (Clerk-free, unit-tested).
- The Figma frames' "Real gaps" banner was a note for that design review only and was intentionally **not** shipped in the app UI; disabled sidebar items already communicate what isn't built.
- Agency and reseller's new Dashboard content is wide/web-only; owner/admin's re-layout reaches phones too (see above).
- No SQL or Python agent files changed, so `supabase/tests/run.sh` and `cd agents && pytest` weren't run — not needed for this change.
- Not verified this round: the logged-in UI was not visually checked in a browser.

## 0.54.39 — Dashboard home page: 3 Figma design options, not built yet (18 Dec)

- Owner asked for a new design (same architecture doc, re-pasted unchanged) for "the dashboard" — clarified that what's live today (0.54.37–0.54.38) is only the nav **shell**; the per-role dashboard **home page** (KPI tiles, charts, decision queue) from the earlier Figma mockups was never built into the real app.
- Built three structurally different design options for that home page in Figma (`gUWlwa3yNKt4yH2JiY56hI`, page "Dashboard home: 3 design options (A/B/C)"), same nav shell, 4 roles each (12 frames): **A** metrics-grid (KPI tiles + chart + decision list), **B** action/queue-first (urgency-ranked task list is the main view, KPIs shrink to a strip), **C** trend/chart-first (one dominant chart, KPIs as inline chips, a real data table instead of a bulleted list). See `docs/OWNER_DASHBOARD_SPEC.md` for the full write-up and composite image.
- Every widget ties to a data source that already exists (Briefing KPIs/`useQueueCounts`, `agency_portal`/`agency_stats`/`agency_balance`, `my_reseller_stock` + transfer history); anything without a real screen (Reports & Analytics/BI, Wallet Management, Training, the reseller buy/deposit/sell/orders/reports items) is marked as a gap on every frame, not invented.
- No recommendation made, no app code changed — per `AGENTS.md`'s redesign rule, this waits on the owner's pick (and whether it's the same option across all four consoles or different per console).

## 0.54.38 — Agency and reseller consoles get the same top-nav + sidebar shell (18 Dec)

- `src/app/agency.tsx` (wide/web only): adds `ConsoleTopNav` and an `AdminSidebar` using the architecture doc's "Agency dashboard" item list, each item pointing at whichever of the existing `Make Money` / `Manage` / `Data` tabs already covers it. Money-gated rows (`Agency Wallet`, `Host Earnings`, `Agency Statistics`, `Agency Reports`) stay empty/disabled for the `agent` role, same as today's tab content; `Training` has no screen and is left disabled rather than invented. Phones are unchanged — the native header and tab-chip row still render exactly as before.
- `src/app/reseller-center.tsx` (wide/web only): same shell, with the architecture doc's "Diamond distribution" list. The page itself is a single scroll (stock, send form, history), so only `Dashboard` has a real section; `Buy Diamonds from Owner`, `Deposit Funds`, `Sell to Agencies`, `Customer Orders` and `Profit Reports` have no screen behind them yet and show disabled.
- `ConsoleTopNav` moved out of `Dashboard.tsx` into its own file (`src/components/admin/ConsoleTopNav.tsx`) so agency/reseller — and `Dashboard.test.ts` — don't pull in Clerk just for the shell.
- `admin/index`, `owner/index`, `agency` and `reseller-center` routes now turn off the native Stack header on wide screens (`headerShown: !wide`) since `ConsoleTopNav` replaces it there; phones keep the native header unchanged.
- `StaffTwoStepGate`, `portalsInApp`/`PortalOnWeb`, `PortalNoAccess`, the `money` role gate and the suspended-agency checks are all unchanged — this is shell only, no new RPCs or screens.
- typecheck, lint, check:duplicates, the full jest suite (137 tests) and build:web all pass.

## 0.54.37 — Real implementation: owner/admin console nav rebuilt around the management architecture (18 Dec)

- Owner confirmed the Figma mockups and said to start on the real build. `src/components/admin/Dashboard.tsx` and `AdminConsole.tsx` now carry the actual nav: a shared `ConsoleTopNav`, a new grouped `AdminSidebar` (owner gets the architecture doc's 14 items + an "Operations" group; admin keeps today's flat 20-section list, unchanged), and `SectionSubTabs` for nav items that cover more than one existing screen. No `Section` key or admin-side screen was removed or renamed — only the navigation shell around them changed.
- **Correction to 0.54.36**: that entry said "only two gaps" (admin-side Reseller Management, Reports & Analytics). Reseller Management was never actually missing — `ResellersSection` already existed and is wired into the new owner/admin nav as before. The only real gap is Reports & Analytics/BI, which has no backing screen yet and shows disabled in the sidebar.
- Agency and reseller console real-implementation (same top-nav + sidebar shell for `agency.tsx` / `reseller-center.tsx`) is next, not done in this entry.

## 0.54.36 — Owner/admin/agency/reseller redesigned together around one management architecture (18 Dec)

- Owner pasted a full management-architecture diagram (Owner → Admin → Agency Owner → Reseller → Users/Hosts/VIP/SVIP, with money-flow and permission-hierarchy charts) and asked for owner, admin, agency and reseller to be remade with it. The wireframe shell from the previous round (top nav + sidebar + widget grid) now applies to all four role consoles, each with the architecture doc's own section list as its sidebar.
- Owner keeps a new "Operations" group under the architecture doc's 14 items (Moderation, Gifts, Events, Support) so it doesn't lose access the console already gives today — flagged to the owner as a question, not decided unilaterally.
- Every item in the doc mapped to an existing section/RPC in `docs/OWNER_DASHBOARD_SPEC.md`'s new table — see the correction in 0.54.37 above.
- Four Figma frames built on a new page in the same file (`docs/design/owner/four-consoles-composite.png`); a standalone Canva architecture infographic built alongside for sharing outside the codebase.
- Still a mockup only — no RPC, RLS, role or payment-flow change was made. The doc's money flow (users → reseller → owner wallet) differs from the live flow (Stripe/Play billing → `internal_credit_payment()`); that stays as-is unless the owner explicitly asks for it.

## 0.54.35 — Owner dashboard: wireframe layout built exactly as drawn (18 Dec)

- Owner sent a full ASCII wireframe (top nav: logo/search/notifications/messages/profile; sidebar; Dashboard content grid) — built exactly as specified, including all widgets: 4 KPI tiles (Users, Hosts, Revenue, Live), Revenue Chart + Live Activity, Recent Users + Pending Verification, Top Hosts + Recent Withdrawals.
- `docs/OWNER_DASHBOARD_SPEC.md` now has this as its own section (`docs/design/owner/owner-wireframe-layout.png`), flagged as not yet reconciled with the 20-item sidebar from the previous round — this wireframe's sidebar is shorter (13 items). Owner needs to confirm which sidebar list is final.

## 0.54.34 — Owner dashboard: updated 20-item sidebar redesign (18 Dec)

- Owner gave a revised sidebar list for the owner panel, replacing the earlier 14-section tree with 20 top-level items: `VIP & SVIP Management`, `Agency Management` and `Reseller Management` split out on their own, plus `Notifications`, `Security Center`, `Audit Logs` and `System Monitoring` promoted to top-level sections.
- Built as a direct Figma redesign on the grouped-sidebar structure (Options A/D), not another three-way comparison — the owner asked for this exact sidebar. `docs/OWNER_DASHBOARD_SPEC.md` now has the verbatim list, the mockup (`docs/design/owner/owner-panel-20-sidebar.png`) and a note that the old 1-14 gap table still needs re-mapping to these 20 items once this is confirmed final. `docs/REMAINING_WORK.md` updated to match.

## 0.54.33 — Owner dashboard: compact redesign, options D-F (18 Dec)

- Owner asked for something more unique and denser than the first three layout options. Same Figma file and skin, same three navigation ideas (grouped sidebar, icon rail, hub grid) rebuilt tighter: smaller type/rows, a 6-tile KPI strip, and every section's full sub-item list shown (with a "+N more" chip where it's too long for the card) instead of a 2-line summary.
- `docs/OWNER_DASHBOARD_SPEC.md` now also has the compact set (`docs/design/owner/owner-options-d-f-compact.png`) alongside the original A/B/C. No option recommended — the owner still picks before anything gets built.

## 0.54.32 — Owner dashboard: three layout options in Figma (18 Dec)

- Built three structurally-distinct layout options for the 14-section owner dashboard IA in Figma — same visual skin as the existing admin console (`docs/design/admin/`), same sample content in all three, only navigation structure differs: **A** grouped sidebar (all 14 sections stacked, open one expands in place), **B** icon rail + context panel (sub-items drill into a side panel), **C** hub launcher + top tabs (no sidebar — a grid of 14 cards, each showing a build-status dot).
- `docs/OWNER_DASHBOARD_SPEC.md` now has the Figma link, a side-by-side PNG (`docs/design/owner/owner-options-a-c.png`) and a neutral description of each option. No option recommended — per `AGENTS.md`, the owner picks before anything gets built.

## 0.54.31 — Owner dashboard target IA, spec only (18 Dec)

- Owner handed over the full 14-section owner dashboard tree (Dashboard, User & Host Management, ID Verification Center, Live Management, Wallet & Finance, Payment Center, Gift Management, Agency & Reseller, Moderation, Content, Analytics, Customer Support, Settings, Infrastructure). Written up as `docs/OWNER_DASHBOARD_SPEC.md`, with a gap table against today's flat 22-tab console (`AdminConsole.tsx`).
- No building yet, per the owner's own choice: next step is three Figma layout options for this IA, to pick from before any of it gets implemented. `docs/REMAINING_WORK.md` and `docs/ARCHITECTURE.md` now point to the spec.

## 0.54.30 — Promoted staff keep ID sign-in until they set up two-step (18 Dec)

- Owner: the moment someone is promoted to agency staff (`add_agency_member`, `create_agency`'s manager) or joins the reseller program, "Sign in with ID" started refusing them outright with "Staff accounts sign in with email, password and their two-step code" — even though nobody has that staff login set up the instant they're promoted; they'd been signing in with their ID like anyone else.
- `internal_id_sign_in_lookup` (`20261218040000_id_sign_in_before_totp.sql`) now only refuses AGENCY_ADMIN/AGENCY_MEMBER/agency staff/active resellers once they've confirmed their own two-step (`staff_totp.confirmed_at`) — until then, ID sign-in behaves exactly as before the promotion (still needs a correct password, unchanged). `OWNER_ADMIN`/`SUPER_ADMIN` are untouched and still refused immediately: those are created directly through "Create staff ID" with a password handed over on the spot, not a silent promotion, so there's nothing to fix there.
- `supabase/tests/10_must_pass.sql`: the existing "resellers are refused" case now expects a reseller with no two-step set up to get through, plus a new case for one who has confirmed two-step, who's still refused. `docs/SECURITY.md`'s "Sign in with ID" section updated.

## 0.54.29 — Search opens right on Home, no jump to Party (18 Dec)

- Owner correction on 0.54.28: tapping Home's search icon shouldn't switch tabs at all — "search someone ID on home page not on party page (party page search and home page search are different but linked)".
- `index.tsx`'s search icon now expands into a text input in the header itself; matching people (by name or 8-digit ID) show in a short list right below, and tapping one opens their profile — no navigation to `/party`, and the `?focus=1` redirect from 0.54.28 is removed.
- The actual lookup (exact-ID or name/`@username` `ilike` match) was pulled out of `party.tsx` into a shared hook, `usePeopleSearch` (`src/lib/peopleSearch.ts`), and the matching-person row into a shared `PersonRow` (`src/components/ui.tsx`). Party's own search box keeps working exactly as before, just now calling the same hook — Home and Party are separate search boxes sharing one search engine, as the owner asked.

## 0.54.28 — Home's search icon opens Party's search, keyboard up (18 Dec)

- Owner: tapping the search icon on Home just silently switches to the Party tab — search lives there (rooms, people, Host IDs), but with no visible search box focused it looked like a dead tap or a bug.
- `index.tsx`'s search button now pushes `/party?focus=1`; Party reads that param (`useLocalSearchParams`) and focuses its existing search input on arrival, so the keyboard is already up and it's clear search is where you landed.

## 0.54.27 — Wealth level star badge, consistent on every profile (18 Dec)

- Owner: the "⭐ Lv N" wealth-level pill on Me should appear the same way on the full profile and the mini profile card — those two instead showed a smaller, tier-coloured square badge (diamond icon) for wealth level.
- New `GradientBadge` (`src/components/ui.tsx`) is Me's existing star pill (icon + label on the brand gradient, or gold) promoted to a shared component — no visual change on Me, just de-duplicated. Wired onto `user/[id].tsx` (full profile) and `ProfileCard.tsx` (mini profile, shown from a live room) in place of `LevelBadge kind="wealth"`. Host level (the mic badge, tier-coloured) is unrelated and unchanged everywhere.

## 0.54.26 — New logo everywhere else: website, OG image, install profile (18 Dec)

- Follow-up to 0.54.25: the coral/sunset "Z" wasn't yet on the marketing website or social share image, both still the old neon-on-black mark.
- `public/logo.png` (nav wordmark icon, apple-touch-icon, `/pay` and `/recharge` headers, `Organization.logo` JSON-LD) and `public/og-image.png` (the `og:image`/Twitter-card preview) regenerated from the same coral mark — `logo.png` is the mark on a rounded cream square (transparent corners, matches the old file's shape); `og-image.png` is the mark + "ZYNALIVE" + "It's Time To enjoy" on cream, same layout as the loading screen.
- The iPhone install profile (`/ios.mobileconfig`) already picks up `assets/icon.png` at build time, so it updated automatically with 0.54.25 — no code change needed there.

## 0.54.25 — New logo & loading screen: coral/sunset "Z" (18 Dec)

- Owner picked "Option A — Coral/Sunset" from the 3 logo + 3 loading-screen concepts shown in Figma (`Zynalive — Logo & Loading Screen (3 options)`), with the tagline "It's Time To enjoy" added to the loading screen.
- New app icon, splash, and Android adaptive icon layers (`assets/icon.png`, `assets/splash-icon.png`, `assets/android-icon-*.png`, `assets/favicon.png`) generated from the chosen logo; the monochrome Android icon is a saturation-based silhouette of the mark. `assets/logo.png` (the in-app `LogoMark` badge, header/sign-in/etc.) is the same artwork cropped to the mark with a transparent background, color preserved, so it reads on both light and dark surfaces.
- Splash/loading backgrounds switched from black to the brand's cream (`#FFF5F1`) to match: `app.json` (`android.adaptiveIcon.backgroundColor`, the `expo-splash-screen` plugin's `backgroundColor`, top-level `backgroundColor`), `LaunchScreen.tsx` (native-splash hand-over screen — Z mark, "ZYNALIVE" and the tagline now in coral, no more cyan), and the website's inline instant-loading HTML (`scripts/web-landing.mjs`) and its inlined `assets/web-splash/loading-ring.webp` copy, so app, splash and website hand-over seamlessly.

## 0.54.24 — Username locked to Zynalive ID (18 Dec)

- Owner: `@username` should always equal the user's Zynalive ID (`profiles.user_number`), not a freely-chosen handle. It was previously optional, independently client-editable (`^[a-z0-9_.]{3,24}$`), and could be left blank or set to anything.
- New `private.profiles_username_is_id()` trigger (mirrors the existing `profiles_user_number` trigger's "client values are ignored" pattern) forces `username := user_number::text` on every insert/update of a live profile. Skipped while `deleted_at is not null`, so it doesn't fight `internal_delete_account()`'s deliberate PII scrub (which nulls `username` along with `display_name`/`bio`/`email`/`avatar_url` — `user_number` itself stays, since IDs are never reused or merged).
- One-time backfill set every existing, non-deleted profile's `username` to its own ID (already globally unique, so no collisions). Client's `update(username)` grant revoked (same lockdown pattern as `avatar_url` in `20261019010000`) — no longer independently writable.
- Username was never a login identifier (sign-in is by `user_number` via `internal_id_sign_in_lookup`) or a stable key anywhere server-side, so this is purely a display/search-handle change with no FK/RLS impact.
- Client: `profile-edit.tsx`'s editable "Username" field replaced with a read-only "Zynalive ID" field; `user/[id].tsx`'s profile header no longer shows a redundant `@username` next to the ID (they're now always the same value).
- `supabase/migrations/20261218030000_username_equals_zynalive_id.sql`.

## 0.54.23 — Manual staff "Verify Zynalive ID" (owner's architecture, 18 Dec)

- Next phase of the owner's "Zynalive Verified ID & Host Management" architecture spec, after 0.54.22's core verification gate: Owner/Admin and an agency's own owner/manager can select any user and click **Verify Zynalive ID** to instantly promote them to a verified HOST, no Didit check required — for cases staff decide by hand (an agency owner who has met the person, an admin handling an edge case).
- New RPC `verify_zynalive_id(p_user, p_note)`: permission matrix is `is_platform_admin()` (any user) or the target's resolved agency being in the caller's `admin_agency_ids()` (their own agency's applicants/hosts only) — no `AGENCY_OWNER` or `MODERATOR` role exists in this codebase, so this reuses the same primitives every other agency-scoped RPC does. Works even with no `host_applications` row at all (a brand-new user who never went through Didit): calls the same `private.ensure_host()` as self-serve `become_host()`, but skips its `verification_required` check — that's the point of a human deciding. Closes out any still-`in_review` application for that user so it drops out of the review queue; refuses `already_verified` on an already-approved host.
- New `hosts.verification_method` (`'ai' | 'manual'`) distinguishes Didit's own auto-approval from a human decision — this RPC or a staff `review_host_application()` approval. Derived in `apply_host_decision()` from whether `host_applications.reviewed_by` is set, so `review_host_application()` itself needed no change. Surfaced in `admin_user_detail()` and shown next to "ID check" in the admin console.
- UI: "Verify Zynalive ID" button in the admin console's user detail (any unverified user) and Hosts table (unverified/declined hosts), and in the Agency portal's Manage tab (Applications and Hosts lists, gated to agency owners/managers). `agency_portal()`'s `applications` now include `user_id` so the portal can call the RPC on a listed applicant.
- Fixed on review before shipping (`20261218020000`): agency resolution checked the latest *application's* agency before the host's own `hosts.agency_id`, so a host already in agency A with a stale/declined application naming agency B could be wrongly claimed by B's manager; a suspended agency could still manually verify its own people (every other agency-scoped action already blocks this); and the manual path didn't enforce the same under-18 refusal the Didit path always has (`profiles.age_check = 'minor'`), letting a third-party agency bypass it. Portal buttons also now hide while the agency is suspended, matching its other Earning tools.
- `supabase/migrations/20261218010000_verify_zynalive_id.sql`, `20261218020000_verify_zynalive_id_fixes.sql`. Tests: `supabase/tests/20_host_verification.sql` (permission matrix, brand-new-user verify, already-verified refusal, agency precedence, suspended agency, minors), `supabase/tests/40_host_applications.sql` (`verification_method` is `ai` for Didit auto-approval, `manual` for human review).

## 0.54.22 — Verification gates becoming a host, with grandfathering (owner's architecture, 17 Dec)

- Owner pasted a full "Zynalive Verified ID & Host Management Architecture" spec: ID verification should gate becoming a HOST, not just earning. Scoped the build order and existing-hosts handling with the owner first (`AskUserQuestion`) — this is the core piece only: **verification gates `become_host()`**, **existing hosts are grandfathered**. Manual staff "Verify Zynalive ID", suspend/ban with a 2-minute video evidence buffer, and the full ID Management dashboard from that spec are later phases, not started yet.
- `become_host()` now refuses (`verification_required`) a brand-new user with no `hosts` row and no approved `host_applications` row — gated by a new, independently-togglable `host_verification.required_to_become_host` setting (defaults on). A user who already has a `hosts` row is unaffected.
- `hosts.grandfathered`: backfilled `true` for every host that existed before this migration (3 live hosts), `false` for every new one. `go_live()`'s own separate verification check (`required_to_go_live`, left off live on purpose — see below) and the client's `needsVerification` (`create.tsx`) both exempt a grandfathered host, so nobody currently streaming was cut off.
- `required_to_go_live` was deliberately **not** flipped on in this migration: `create.tsx` reads it directly, and every client already installed has no concept of `grandfathered` yet — flipping it now would wall off every existing unverified host before an updated client ships. The new gate doesn't need it: `become_host()`/`internal_submit_host_application()` are the only two places that ever grant the HOST role, and both are fixed here.
- Two pre-existing bugs found and fixed in the same pass: `internal_submit_host_application()` called `ensure_host()` (granting HOST) before the application's status was even computed, so a `declined`/`in_review` applicant still became a host — now it only runs on `approved`. `review_host_application()` (human review of an `in_review` application) never called `ensure_host()` at all, so an applicant approved this way never actually got host access — fixed.
- Discovered mid-build: `go_live()` and `internal_submit_host_application()` had both been edited directly on the live database since their migration files were written (CNIC-reuse detection, liveness-status checking and auto-approve gating on the latter; follower notifications on the former) — no migration file matched what was actually running. Copied the live function bodies (`pg_get_functiondef`) as the base for this migration instead of the stale file versions, so nothing already shipped was silently rolled back.
- `supabase/migrations/20261217060000_host_verification_gate.sql`. Client: `src/lib/profile.tsx` (`HostInfo.grandfathered`), `src/app/(tabs)/create.tsx` (`needsVerification` now also covers becoming a host, not just going live). Tests: `supabase/tests/20_host_verification.sql` (new become_host()/grandfathering cases), `supabase/tests/40_host_applications.sql` (updated for the no-longer-unconditional `ensure_host`), `supabase/tests/10_must_pass.sql` (fixture-only `tests.ensure_host` helper, since its hosts no longer qualify to self-serve via `become_host()`).

## 0.54.21 — "Admins & staff" layout: owner's pick (Figma option 3, 17 Dec)

- Three layouts were put in Figma next to the existing owner-console frame for the "Admins & staff" screen (stacked, split columns, list + overlay) — owner picked **option 3**: the staff list is the primary view, and "Create staff ID" opens in a Sheet instead of sitting inline above the list.
- `src/components/admin/AdminConsole.tsx`: `CreateStaffIdForm` → `CreateStaffIdSheet`, now rendered from a "+ Create staff ID" button next to the list instead of as an always-visible `Card`. On success it swaps its own content for the one-time credentials (same Sheet, no second popup) rather than closing — "Done" then closes it and refreshes the list. No server-side change; `admin-create-staff-id` and `internal_owner_create_staff_id` (0.54.19) are unchanged.

## 0.54.20 — Fix: sign-in test broken by the Supabase Auth dual-login check (bug check, 17 Dec)

- `SecondFactorStep.test.tsx` started failing after the Supabase Auth dual-login check (`staffAuthClient.auth.signInWithPassword`, ahead of the Clerk flow in `src/app/(auth)/sign-in.tsx`) shipped: the test didn't mock `@/lib/staffAuth`, so the real lazy client tried to build itself with an empty URL (`env.supabaseUrl` is blank under Jest) and threw, short-circuiting `onSubmit` before it ever reached `signIn.create`. This was a test gap only — the real app behaves correctly, since every real user does have a Supabase URL. Fixed by mocking `staffAuthClient` to return no session, same as every real Clerk-only user gets. No other test exercises `sign-in.tsx`, so nothing else was affected.

## 0.54.19 — Owner console: "Create staff ID" (owner, 17 Dec)

- Owner asked for a way to create a brand-new staff login from the owner console, instead of doing it by hand against the live database (which 0.54.18's finding on Marvin's account needed). New "Create staff ID" card at the top of **Admins & staff**: name, email, and a role (`SUPER_ADMIN` / `AGENCY_ADMIN` / `AGENCY_MEMBER` — never `OWNER_ADMIN`), then a one-time Sheet with the email and a generated temporary password, same UX as the existing "Reset password" (`src/components/admin/OwnerControls.tsx`).
- `supabase/functions/admin-create-staff-id/index.ts`: creates the Supabase Auth account (`auth.admin.createUser`, service role) with a random 16-char password, then calls the new `internal_owner_create_staff_id(p_owner, p_auth_user_id, p_display_name, p_role)` RPC (`20261217050000_owner_create_staff_id.sql`) to link the profile — owner-only, never grants `OWNER_ADMIN`, writes the audit line directly (not `private.audit()`, which would record a null actor under the service role with no JWT — same reasoning as `internal_staff_password_reset`). If the RPC rejects the request, the just-created auth user is deleted so nothing is left orphaned.
- Test coverage added to `supabase/tests/10_must_pass.sql`: clients can't call the RPC directly, only the owner may call it, it never grants `OWNER_ADMIN` or `USER`, a blank name is refused, and a successful call is audited.

## 0.54.18 — Owner console at h1.zynalive.com, above the admin console (owner, 17 Dec)

- Owner asked for an owner-only portal, admin "below" the owner, designed first in Figma (3 options on the existing admin console design, `docs/design/admin/admin-options-a-c.png`) and picked Option A, "Neon command" (`https://www.figma.com/design/gUWlwa3yNKt4yH2JiY56hI`).
- `src/components/admin/AdminConsole.tsx`: the admin console moved out of `src/app/admin/index.tsx` into a shared component, `AdminConsole({ variant: 'admin' | 'owner' })` — "never duplicate what exists". `src/app/admin/index.tsx` and the new `src/app/owner/index.tsx` are now thin route wrappers. The owner variant adds two owner-only sections on top of every admin one: **Admins & staff** (every staff account and its role, via the new `list_staff_accounts()` RPC) and **Security & 2FA** (the `staff_two_step.enforced` switch, via the existing `set_staff_two_step()` RPC — no UI existed for it before).
- Plumbing: `h1.zynalive.com` added next to admin./agency./reseller. in `vercel.json` (→ `/owner`), `src/lib/subdomain.ts` (`PortalHost` gains `'owner'`, mapped from the `h1` prefix) and `src/lib/portals.ts` (`Portal` gains `'owner'`; `portalUrl('owner')` special-cases `h1.<site>` since the generic `<portal>.<site>` template doesn't hold for it).
- Look: the owner console forces the existing `neon` theme preset regardless of the app's own look or dark-mode setting (`ForceOwnerTheme` context in `src/lib/theme.ts`, exported as `ownerPalette`, mirroring the existing `ForceDark` pattern) — almost every admin-console component already reads its colors from `useTheme()`, so this recolors the whole console with no further component changes.
- **RBAC fix, done alongside this because the owner-only gate needed it to mean something**: `OWNER_ADMIN` and `SUPER_ADMIN` were one undifferentiated tier everywhere except `staff_password_reset`. New `is_owner()` (`20261217040000_owner_console.sql`) is OWNER_ADMIN-only, mirrored client-side as `useProfile().isOwner`. `set_user_role` was SUPER_ADMIN-only — a real bug, since it meant the owner alone couldn't change anyone's role; it's now owner-only, and never grants or changes an `OWNER_ADMIN`'s own role. `apply_moderation_action` had no protection at all for an `OWNER_ADMIN` target (only `SUPER_ADMIN` targets were even checked); it's now: `OWNER_ADMIN` is never moderatable by anyone, and a `SUPER_ADMIN` target needs the owner. `is_platform_admin()` and `current_app_role()` were left untouched.
- **Found while wiring this up, fixed on the owner's go-ahead:** the live database had two `OWNER_ADMIN` accounts — the owner and Marvin's staff account (created at `SUPER_ADMIN` intent in 0.54.14's Phase 0 but inserted as `OWNER_ADMIN`). Flagged here first since changing anyone's role needs the owner's approval; the owner then asked for Marvin to move to `SUPER_ADMIN`, done directly against the live database. Marvin keeps full admin-console access; the owner console is now the owner's alone.
- `docs/ARCHITECTURE.md` and `docs/SECURITY.md` updated for the new portal and the role hierarchy.

## 0.54.17 — Supabase-Auth staff can now sign in with their Zynalive ID too (owner, 17 Dec)

- Owner asked for ID sign-in to work for Marvin's account as well, reversing what 0.54.16 below called a settled boundary. `internal_id_sign_in_lookup()` (`20261217030000_id_sign_in_supabase_auth.sql`) now also returns `auth_user_id`, so a Supabase-Auth staff account (today, just Marvin's) can go through: the `id-sign-in` Edge Function checks its password against Supabase Auth itself instead of Clerk (no Clerk identity to check against), and returns a Supabase session instead of a Clerk ticket. `id-login.tsx` sets that session (`staffAuthClient.auth.setSession`) the same way `StaffSignIn`/`sign-in.tsx` already do.
- The one real trade-off, kept as small as possible: a Clerk sign-in ticket deliberately skips Clerk's second factor, which is why staff were refused here in the first place. Supabase-Auth sessions aren't covered by `staff_second_factor_ok()` yet (open gap, 0.54.14), so this path still refuses with the same `use_staff_sign_in`/`account_restricted` the Clerk path already used, whenever `platform_settings.staff_two_step.enforced` is on — today that's off, so Marvin's case works, but turning two-step enforcement on will lock Supabase-Auth staff out of ID sign-in until that gap closes too. Plain Clerk staff accounts (no `auth_user_id`) are refused on this screen exactly as before.
- `docs/SECURITY.md`'s "Sign in with ID" section updated to describe both branches.

## 0.54.16 — Supabase Auth login also works on the regular consumer app (owner, 17 Dec)

- Marvin tried to sign in to the regular app (not a staff portal) with her Zynalive ID + password and was correctly refused — ID sign-in deliberately blocks staff/admin accounts (`internal_id_sign_in_lookup`, reason `staff`), and her login is Supabase Auth, not Clerk, so it was never going to match there either. Her real login is email + password on admin./agency./reseller.zynalive.com.
- Owner then asked to wire the same account into the regular zynalive.com app too. `src/app/(auth)/sign-in.tsx` (the plain email + password screen, used on the consumer app when it isn't a staff portal) now tries the Supabase Auth sign-in first, exactly like `StaffSignIn` already does — same `staffAuthClient`, same fallback. Nobody else has a Supabase Auth login, so this is a no-op for every other account and falls straight through to the unchanged Clerk flow.
- "Sign in with ID" was intentionally left untouched here as a security boundary — since reversed above, at the owner's explicit request, by gating the new path on `staff_two_step.enforced` instead of removing the check outright.

## 0.54.15 — Fix: Phase 0's requesting_user_id() broke every Clerk login app-wide

- **Real outage, caused by this session, fixed same day.** `20261217010000_supabase_auth_login.sql` rewrote `requesting_user_id()` as a plain SQL `CASE`. Postgres can hoist an uncorrelated subquery out of a `CASE THEN` branch as an unconditional InitPlan — it ran the Supabase-Auth lookup (`auth.uid()`, which casts the JWT's `sub` claim to `uuid`) even for Clerk tokens, whose `sub` is `user_...` and isn't a uuid. Every Clerk-signed-in request started failing with `invalid input syntax for type uuid` — reported by the owner from a screenshot of the Me tab erroring on zynalive.com.
- Fixed in `20261217020000_fix_requesting_user_id_hoisting_bug.sql`: the same function, rewritten as `plpgsql` with a real `IF`/`ELSE` — a procedural branch, not a single planned expression, so only the taken branch ever runs. Verified directly against both a simulated Clerk JWT and a simulated Supabase Auth JWT before shipping.
- Applied straight to the live database the moment the owner's screenshot showed the error, ahead of this commit landing.

## 0.54.14 — Supabase Auth login, Phase 0: staff pilot + Marvin's account (owner, 17 Dec)

- Owner decision: retire Clerk for Supabase Auth logins (everything else — Cloudflare D1/Workers, LiveKit, Stripe — unchanged). Full plan, phases and risks: `docs/SUPABASE_AUTH_MIGRATION.md`. Cross-referenced from `docs/CLOUDFLARE_MIGRATION.md` and `docs/MIGRATION_PLAN.md` (an older, separate, undeployed plan — not what this change does).
- `requesting_user_id()` now also accepts a Supabase Auth token, mapped to a profile via a new `profiles.auth_user_id` column (`20261217010000_supabase_auth_login.sql`). Every existing Clerk login is unaffected — this is additive only. New `internal_create_staff_account()` (service-role only) creates a profile with no Clerk identity, for an account that only ever logs in through Supabase Auth.
- `src/lib/staffAuth.ts`: a separate Supabase Auth client for this login path (the main `useSupabase()` client authenticates every query with Clerk's token and can't run its own `auth` session at the same time). `SupabaseProvider` now checks this client's session first, before falling back to Clerk — unchanged for every account that doesn't have one. `StaffSignIn` tries this sign-in first; it always fails (and falls straight through to Clerk, unchanged) for existing staff who have no Supabase Auth login yet. Signing out now also ends this session.
- Marvin's account created end-to-end on Supabase Auth: admin (`OWNER_ADMIN`), agency owner (new agency "Marvin"), reseller (created **inactive** — no real WhatsApp number given yet, so nothing shows to customers until the owner supplies one), and the owner-verified badge. Zynalive ID `81197561`, display name ᗰᗩᖇᐯƖᑎ, login `marvin@zynalive.com` (temporary password handed to the owner directly, not written here).
- **Known gap, stated not hidden:** staff two-step verification (`staff_second_factor_ok()`) still only reads Clerk's session claims; a Supabase-Auth staff login isn't covered by it yet. Not a problem today since `platform_settings.staff_two_step.enforced` is still off, but it's real follow-on work before that switch can go on for Supabase-Auth accounts. The Cloudflare Worker's own Clerk-token check is also unchanged by this phase — see the migration doc's Phase 3. **Fixed 28 Dec 2026** — see that date's entry below; `staff_two_step.enforced` is on live today, and this gap meant a Supabase-Auth staff account could never actually pass it.

## 0.54.13 — Staff sign-in (admin./agency./reseller.zynalive.com): Sunset coral kit (owner, 17 Dec)

- Replaced the "Midnight gold" black-and-gold staff sign-in screen (picked 20 Nov) with the Sunset coral + frosted-glass kit: coral badge/headline accents, the form sits on a `GlassPanel` over the same ambient `GlowBackdrop` as the panels behind it, and the Continue/Verify buttons are now the shared `Button` component instead of a one-off gold gradient button.
- Same screen, same logic (password → optional 6-digit code / backup code) — visual-only change.

## 0.54.12 — Agency and Reseller panels: Sunset coral kit + glass (owner, 17 Dec)

- Agency portal (`src/app/agency.tsx`): replaced the "Midnight gold" black-and-gold look (picked 21 Nov) with the same Sunset coral + frosted-glass kit as the admin console — coral commission ring, coral accents, frosted `AgencyCard` panels over the ambient backdrop, the shared `Button`/`Chip` components instead of one-off gold buttons and chips. The screen now also follows the system light/dark theme like every other screen, instead of being forced into dark mode.
- Reseller portal (`src/app/reseller-center.tsx`): added the same coral ambient backdrop (`GlowBackdrop`) behind its balance/send/history cards.
- `GlassPanel` and `GlowBackdrop` (the admin console's frosted-card and ambient-backdrop helpers) moved from `src/components/admin/Dashboard.tsx` to `src/components/ui.tsx`, so any screen can reuse them — `src/components/admin/Dashboard.tsx` keeps a re-export so nothing else needed to change. `DiamondBalanceCard`/`SendDiamondsCard` in `src/components/DiamondTransfer.tsx` (used only by Agency and Reseller) now use `GlassPanel` instead of the app-wide `Card`.
- The app-wide `Card` and `StaffSecurityCard` (also used on the regular profile tab) are unchanged.

## 0.54.11 — Admin console: glass cards everywhere (owner, 17 Dec)

- Extended the frosted-glass look from the Briefing dashboard to the rest of the admin console: Users, Hosts, Live rooms, Payments, Gifts, Packages, Word filters and every other section now sit on the same frosted `AdminCard` instead of the app's plain `Card`. New `AdminCard` in `src/components/admin/shared.tsx` wraps the existing `GlassPanel` so every admin screen reads from one place.
- The app-wide `Card` component (used by every other screen) is unchanged — this only touches admin-only files, so nothing outside the admin console is affected.
- Still open: the owner's separate Agency and Reseller portal screens (`agency.tsx`, `reseller-center.tsx`) use different, app-wide shared components (not the admin console's `Card`), so giving them the same glass treatment is a bigger, separate change — and `agency.tsx` is still waiting on the owner's Figma A/B/C pick before any visual change there.

## 0.54.10 — Admin console: glass cards (owner, 17 Dec, reference video "Glassy Dashboard")

- The owner's "Briefing" dashboard (sidebar, number cards, "Needs your decision" queue, system health) now sits on frosted, translucent glass cards over a soft coral ambient backdrop, instead of flat surfaces — real backdrop blur on iOS and web, a solid tint on Android where blur isn't available. New `GlassPanel`/`AdminBackdrop` helpers in `src/components/admin/Dashboard.tsx`, reusing the app's existing glass system (`GlassBlur`/`GlassSheen` from `src/components/ui.tsx`) rather than adding a new one.
- The rest of the admin sections (Users, Hosts, Payments, etc.) still use the plain `Card` component for now — only the dashboard home got the glass treatment in this pass.

## 0.54.9 — Admin console: Sunset coral kit (owner, 17 Dec)

- Owner reviewed 3 Figma options for the admin console ("Admin console · A/B/C") and picked **B**, the same coral Sunset look used everywhere else, replacing the "Option A · Neon command" violet/navy look picked on 12 Dec. The sidebar, number cards, decision queue and health card already read their colours from the app theme, so they switched automatically; the one hand-drawn piece — the Canva neon header photo — is now a coral gradient card with a shield badge and "Owner · full access", matching the Figma reference.
- `admin.zynalive.com` is this same screen (the Expo app's web build); there is no separate website admin page to redesign.

## 0.54.8 — Go live screen: buttons in the coral kit (owner, 16 Dec)

- Kept the Go Live camera screen's layout exactly as it was (dark glass bars, round tools down the right, mode circles, category chips); only the buttons themselves now use the Sunset coral gradient from the Figma kit, matching every other primary button in the app: the round Flip/Cover/Creator Center tools, the selected Live/Audio/Multi mode circle, the selected category chip and seat-layout pill, and the Go live button (now a full-width pill with a radio icon, like the gift Send button).
- The cover-picker's dashed outline and hint text switched from the old neon teal to the same coral.

## 0.54.7 — New diamond recharge tiers and host/agency payout rate (owner, 16 Dec)

- Recharge (Pakistan): new 15-tier price list, still Rs 2.5 per diamond, with a bulk bonus of 2% from Rs 10,000 and 3% from Rs 30,000 (up to Rs 400,000 = 164,800 diamonds). Old flat-rate packs are retired, not deleted.
- Host payout: Rs 1,600 per 1,000 beans withdrawn, 64% of the diamond's Rs 2,500 value (previously Rs 2,500 per 100,000, i.e. Rs 25 per 1,000). Agency commission: Rs 500 per 1,000 beans (20%). Platform keeps Rs 400 per 1,000 (16%), or the full Rs 900 fee when the host has no agency. Minimum withdrawal is now Rs 1,000.
- `docs/ECONOMY.md` updated with the new tables and math.

## 0.54.6 — Security: validate the chat partner id before it reaches a filter string

- Fix: a DM's URL (`/chat/[userId]`) was read straight into the Supabase query's `.or(...)` filter string with no check, so a crafted link could reshape that filter's grouping. Row Level Security on `direct_messages` already limits every read to rows where *you* are the sender or recipient, so this could never expose someone else's messages — but we now reject the page outright (with a clear error state) unless the id in the URL is a well-formed UUID, closing the gap. Added a small `isUuid()` helper in `src/lib/types.ts` for the same check elsewhere.
- Reviewed every other place a variable is spliced into a Supabase `.or()`/`.filter()` string: search terms (`party.tsx`) were already sanitized, and the rest use the signed-in user's own id or a server-derived value (`my_region()` RPC), not raw user input — no changes needed there.
- Edge Functions and Postgres migrations already parameterize dynamic SQL (`USING` placeholders) or loop over fixed, hard-coded lists — no raw-SQL injection risk found.

## 0.54.5 — Welcome and sign-in pages in Sunset (Figma B)

- Welcome: a cream page with a soft pink top, a coral gradient logo tile with a white Z, the wordmark and tagline, then pill buttons: **Continue with email** (coral gradient), Google, Apple (not on Android), phone and Zynalive ID (cream). The live-card background, the dark glass look and the round OR buttons are gone; every sign-in method and the "Last used" tag are unchanged.
- Sign-in, sign-up, forgot password, ID, phone and complete-sign-up pages (`AuthShell`): back arrow and title on the left, muted subtitle, the form directly on the cream page (white fields with pink borders). No more dark glass card.
- The logo tile (`LogoTile`) is drawn in code (gradient + letter) instead of the neon logo image. The app icon and splash image are still the neon Z; a coral icon needs new artwork (Canva) and a new build.

## 0.54.4 — Gift panel and live room in Sunset (Figma B); round avatars never squash

- Fix (owner screenshots, 16 Dec): avatars and their rings were squeezed into ovals with flat sides on the Me page and in the live room's top gifters, because a narrow row shrank them. `Avatar`, `FramedAvatar` and the Me ring now have `flexShrink: 0`, so the full circle always shows.

- Gift panel (`GiftSheet.tsx`): the floating glass cards became a solid white sheet with 28 px top corners, a "Send a gift" title with a close button, tabs with a coral gradient underline, outlined gift cards (coral border when chosen) with gold prices, and a bar with a cream balance pill, quantities and a gradient Send pill. Recipient pills (host, All, opponent) stay dark glass over the video with a coral outline. All features are unchanged (PK targets, categories, price sort, any number 1–999).
- Gift toasts in the room use a coral-to-orange gradient instead of blue.
- Live and party rooms: the app's dark palette in Sunset is now "Sunset night" (`sunsetNight` in `theme.ts`): the same near-black glass with coral buttons, Follow button and selected states (also used by Settings → Dark mode). The heart button is coral and the gift button is a coral gradient circle with a gift icon (it was the 3D present; `Object3DButton` stays for other screens).

## 0.54.3 — Go live button in the middle of the tab bar (Figma B)

- The round Go live button now sits in the middle of the bar on Home, Party, Messages and Me (a gradient circle with a ring, icon only; label stays for screen readers). It replaces the bottom-right button that showed on Home only (owner's 9 Dec choice, replaced by the Figma B layout on 16 Dec). The bar keeps an empty middle slot so the four tabs stay evenly spaced. Computers still get Go live in the sidebar.

## 0.54.2 — Me page in Sunset (Figma B)

- `src/app/(tabs)/profile.tsx` was hard-coded dark neon; it now reads the theme: cream page, coral-to-orange avatar ring, gradient Lv and SVIP pills, Diamonds (coral) and Beans (orange) gradient cards, a white card with 46 px gradient icon tiles for the shortcuts, and Support / Settings rows with soft icon tiles. Behaviour, links and data are unchanged.

## 0.54.1 — Rounder buttons and corners (Sunset, Figma B)

- Owner: "Adjust buttons and every corner", 16 Dec 2026. `radius.pill` is now 999, so every `Button`, segmented tab, switch and pill input is fully round (it was an 8 px rounded rectangle since 20 Nov). Inputs 18 px, Home live cards 20 px.
- Small tags, badges and chips that used 6–10 px corners are now fully round, and padded boxes that used 6–10 px are 14 px (55 places in 38 files; 20 px dots and 16–20 px counters were already round and are untouched). Live-room tags use the same rule.
- Tests pass (135); typecheck and lint pass.

## 0.54.0 — App look: Sunset (Style B of the Figma full redesign)

- Owner picked Style B of "Full app redesign — 3 styles (Dec 2026)", 16 Dec 2026. New theme preset `sunset` in `src/lib/theme.ts` (now Zynalive's `brand.json` preset): cream #FFF5F1 pages, white cards, #E11D5A coral buttons (white text 4.6:1), a pink-to-orange banner gradient, gold coins, red LIVE; live rooms stay dark (aurora), Settings → Dark mode switches everyday screens to aurora.
- The Home event banner now draws the theme gradient with a trophy (flash for PK) instead of the neon art; purple gradients on wallet, agency, my data, portal and 404 pages became coral.
- Colours and the banner are done. Still to do to match every Figma B frame: screen-by-screen layout differences (Me grid tiles, gift panel, VIP, admin pages stay on their own looks), and new event art for the Events page.
- Tests: theme tests rewritten for Sunset (135 pass). Night neon is still selectable for other brands.

## 0.53.2 — Old phone-code function removed

- Owner approved, 12 Dec 2026. Removed the unused Edge Function `phone-otp` (Didit phone codes) and its helper and tests from the code, `config.toml` and `docs/API.md`. The app already signs in by phone with Clerk SMS. The migration `20261209010000_phone_otp_sign_in.sql` stays (history). The deployed copy must be switched off in the Supabase dashboard (Edge Functions → phone-otp → delete); the tools I have cannot delete a function.

## 0.53.1 — Payment fixes: buyers who paid always get coins; refunds send the money back

- Owner approved, 12 Dec 2026 (from the money review). `20261212010000_payment_recovery.sql` (applied live):
  - A Stripe amount that doesn't match the coin pack no longer closes the payment as failed for good. It goes to the new status `needs_review`, is never credited, and owners and super admins get a "Payment needs review" notification to refund it.
  - A payment closed as failed before Stripe confirmed it (for example by the 2-hour safety net) is credited once when Stripe's verified data later says it was paid with the right amount (audit `payment_recovered`).
  - Approving a card refund now sends the money back first: new Edge Function `refund-send` (deployed) checks the caller is an admin with their own sign-in (staff two-step included), refunds in Stripe with the idempotency key `refund:<payment id>`, then takes the coins back and closes the request (`internal_refund_target`, `internal_complete_refund_request`). If Stripe refuses, nothing changes. `review_refund` still denies requests and approves store purchases (refunded in the store), but refuses to approve card payments alone.
- Admin → Refunds: Approve on a card payment calls `refund-send`; the confirmation says the money goes back to the card.
- Tests: new `supabase/tests/99_payment_recovery.sql` (13 checks); `10_must_pass.sql` keeps "a wrong amount never credits". All database tests pass.

## 0.53.0 — Owner console: Option A "Neon command"

- Owner picked A (12 Dec 2026, Figma "Admin panel — 3 options (Canva + kit)"). On admin.zynalive.com (wide screens) the sidebar is now grouped (Overview, People, Money, Content, Safety, Settings) with icons and red counts on what is waiting.
- Briefing opens with a header using the Canva neon art (`assets/admin/hero-neon.jpg`): "N things need your decision", whether an AI CEO briefing is ready, and whether the health checks pass. Then four number cards (live now, new users 24 h, day-7 retention, waiting for you), the "Needs your decision" list (withdrawals, host applications, reports, AI proposals, refunds, support; Review opens the section), and the latest 5-minute health run per check. The AI CEO briefing cards follow; domain status now says OK / Watch / Problem in words.
- Code: `src/components/admin/Dashboard.tsx`, wired in `src/app/admin/index.tsx`. Counts are head-only queries under existing staff RLS. Test: `src/components/admin/__tests__/Dashboard.test.ts`.

## 0.52.0 — Event banner back on Home (swipeable)

- Owner, 11 Dec (screenshot reference): the hidden pull-down "second floor" is replaced by a swipeable event banner right under the feed tabs on Popular. One slide per event running now, then the next ones coming up (up to 6), with page dots; it moves on every 4.5 s (not with Reduce Motion) and pauses while touched. Tap opens the event; with no event, one slide opens the events list. Uses the E3 neon art. `EventCarousel` in `src/components/HomeHero.tsx`; Home (`src/app/(tabs)/index.tsx`) no longer has the pull-down scroll logic.
- Test: `src/components/__tests__/HomeHero.test.ts`.

## 0.51.3 — No more pop-up boxes for messages

- Owner, 11 Dec ("remove these kind of messages from my all app"): a pop-up that only informs (no buttons, or a single OK) is now a small note at the top that fades away by itself (2.5–8 s, tap to close). One change in `src/lib/alert.ts` / `alert.web.ts` covers all ~140 places; `src/lib/notice.ts` + `src/components/NoticeHost.tsx` (mounted in the root layout). Questions with a choice (Cancel + action, e.g. "End your party?") stay as dialogs.
- PK: "No one to match" no longer shows at all; the sheet already says no one is live.
- Tests: `src/lib/__tests__/notice.test.ts`.

## 0.51.2 — n8n diagrams of the backend and the app

- Two importable n8n workflows that are diagrams only (owner, 11 Dec): `automation/n8n/10-diagram-backend-automation.json` and `11-diagram-app-architecture.json`. Coloured zones are sticky notes and every box is a "No operation" step, so they change nothing. Pictures in `docs/design/n8n/`; rebuilt by `scripts/make-n8n-diagrams.py`.

## 0.51.1 — Pull down opens Events; neon Home header

- Owner, 11 Dec: the Home event banner must not stay open. Pulling Home down past the line and letting go now opens the full Events page (the event running now, else the events list); the banner tucks away behind it, so closing Events lands back on the feed. A short pull or a fling just tucks it away.
- Home's header strip uses the Night neon colours (was hard-coded blue with a gold edge).
- Following / Nearby / New tabs were white text on a light chip in the neon look; they now use the dark card colour.

## 0.51.0 — Night neon look and neon event banners

- Owner's picks from the Canva options (11 Dec 2026, `docs/design/canva/`): **L2 Night neon** for the app look, **E3 Neon night** for events, **G2 Luxury gold** for gifts (gifts come later).
- New theme preset `neon` (`src/lib/theme.ts`), now Zynalive's look in `brands/zynalive/brand.json`: deep indigo pages (#0B0A1F), dark violet cards, violet buttons (#7C3AED, white text), magenta-to-violet selected state, cyan highlights (#22D3EE), gold coins, red LIVE. Live rooms use the same palette. All dark, so Settings → Dark mode is hidden. This pick replaces the earlier "no purple" rule for Zynalive; other brands keep their presets.
- Event cards and Home's pull-down event poster now use E3 neon art (`assets/events/gift-race.webp`, `assets/events/pk-battle.webp`, listed in `src/lib/eventArt.ts`). The pictures have no words; the event's own title is drawn on top, so new events need no new art.
- Hard-coded blue banner gradients (agency, wallet, my data, admin, not-found, web portal, room rank) switched to the neon violet.

## 0.50.0 — Moving to Cloudflare: phase 1 built (Workers, D1, R2)

- Owner, 11 Dec 2026: Clerk for users, Cloudflare Workers for the backend, D1 for the database, R2 for photos and files. Plan and status: `docs/CLOUDFLARE_MIGRATION.md`. The app keeps running on Supabase until each part is switched; money moves last.
- Created on Cloudflare: D1 `zynalive-db` (13 tables: profiles, follows, blocks, photos, notifications, settings, gift catalog, events, rooms), D1 `zynalive-cache`, R2 `zynalive-backups` (private).
- New Worker API `workers/api` (Hono): Clerk token check, own-profile edits limited to safe fields, follows and blocks, notifications, avatar and photo uploads to R2 (JPG/PNG/WebP, 5 MB, own folder), public live rooms, gifts and events, Clerk webhook with Svix signature. 7 tests. Deployed 11 Dec at https://zynalive-api.kshahriyar888.workers.dev (Clerk check confirmed, 56 profiles, 72 gifts, 1 follow and 3 rooms copied into D1). New Clerk users get a profile on their first signed-in call.
- `workers/api/scripts/copy-from-supabase.mjs` copies phase-1 data into D1 (repeatable).
- During the move, `edge-cache-sync` (new Edge Function, every minute) copies live rooms, active gifts and upcoming events into `zynalive-cache`; a small read-only Worker `workers/edge-cache` serves them. Idle until `CLOUDFLARE_API_TOKEN` is set.
- Nightly database backups also go to R2 `zynalive-backups` once the three R2 GitHub secrets are set.

## 0.49.2 — Cloudflare R2 storage connected

- Owner, 11 Dec: R2 is on. Bucket `zynalive-media` created (eastern North America, beside the database). The owner saved `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` as Supabase secrets; `config-status` now reports them as `r2_storage` (ready). - The video worker can now write finished videos (HLS renditions, thumbnails, subtitles: the files viewers download) to R2, which charges nothing for downloads. It switches on when `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` are set on the worker (`render.yaml` lists them); sources stay in Supabase's private `uploads` bucket. Requests are signed with AWS Signature V4, tested against AWS's published example. Nothing to copy: the live database has no videos yet (only 7 small avatar and cover images, which stay in Supabase).
- Still to do: a public address for the bucket (`media.zynalive.com`, needs zynalive.com on Cloudflare), then `platform_settings.media.media_base` points there.

## 0.49.1 — Phone codes back on Clerk SMS

- Owner, 10 Dec ("Clerk for sign up and sign in", Clerk SMS plus email and Google): phone sign-in and sign-up use Clerk's SMS codes again, as before 0.43 (`/phone`: a known number signs in, a new number creates the account). Didit is no longer needed for sign-in; the `phone-otp` function stays deployed but the app doesn't call it. Google and email sign-in are unchanged. Needs Clerk → User & authentication → Phone turned on, with Pakistan (+92) allowed for SMS.

## 0.49.0 — Security audit and nightly backups

- Owner, 10 Dec (monitoring: security audits, database backups): the 5-minute health check now has an 8th check, `security` (`internal_security_audit`): every public table must have row level security, no unexpected security definer function may be open to signed-out users, no unexpected storage bucket may be public. A finding fails the check and alerts the owner. First live run: all clean.
- The Supabase project is on the free plan, which keeps no backups. New GitHub workflow **Database backup** dumps the app's schemas every night at 02:13 Pakistan time, checks the dump can be restored, encrypts it and keeps 30 days. Needs the `SUPABASE_DB_URL` and `BACKUP_PASSPHRASE` repository secrets (owner).

## 0.48.2 — Phone codes by WhatsApp first

- Owner, 10 Dec ("use WhatsApp first"): sign-in codes for phone numbers (Pakistan included) go by WhatsApp first and by SMS when WhatsApp can't deliver (`phone-otp` send tries `whatsapp`, then `sms`; a blocked number or too many codes stop at once). The code screen says "on WhatsApp" or "by SMS" and offers "No WhatsApp? Send by SMS instead". Codes still need a Didit balance above $0.

## 0.48.1 — Firebase Cloud Messaging for Android push

- Owner, 10 Dec: Firebase project `zynalive-514818` added. `google-services.json` (public identifiers only) is in the repo and `android.googleServicesFile` points to it, so Android builds register with FCM and get push tokens. Pushes still go through Expo's push service (`push-send`), which needs the FCM V1 service account key uploaded on expo.dev (owner); that private key is never committed (`.gitignore`). No Firebase SDK is added: `expo-notifications` already uses FCM.

## 0.48.0 — Health checks every 5 minutes (safe self-healing)

- Owner, 10 Dec (monitoring diagram, option 1): a `health-check` function now runs every 5 minutes from the database's scheduler and tests login, live video, wallet, API, chat, storage and payments. It fixes only what is safe: card payments Stripe has already decided (credited or closed through the same functions as the Stripe webhook) and live rooms LiveKit has already closed. Anything riskier (payments Stripe can't settle after 2 hours, database over 400 MB) becomes a proposal for the owner. Each run is stored in `health_runs` (admins only). Alerts go by email when something breaks or recovers (and hourly while it stays broken), plus a weekly report on Mondays at 9:07 am Pakistan time; WhatsApp or Slack through an n8n webhook when `ALERT_WEBHOOK_URL` is set. First live run: all 7 checks passed in about 1 second, and one expired card payment was closed as Stripe reported.

## 0.47.1 — APK build: free disk space first

- Bug check, 10 Dec: APK build 32 failed with "No space left on device" during the Android compile, so no new APK came out. The workflow now removes the runner's unused toolchains (.NET, Haskell, CodeQL, Boost, Swift, PyPy) before building. Build 33 then ran out of memory while bundling the app's JavaScript; the workflow now adds 8 GB of swap, caps the bundler at 4 GB and runs 2 Gradle workers instead of 3.

## 0.47.0 — Me page redesign (B3 · Neon dark)

- Owner, 10 Dec (picked B3 from Canva "Me" options B1–B3, the common live-app layout): Me is now dark with the logo's purple-to-cyan glow. Photo on the left in a glowing ring with name, ID, Lv and SVIP badges (opens your profile); Friends · Following · Fans · Visitors; Diamonds and Beans cards (Beans only for hosts and anyone with earnings); an SVIP banner; one 4-column grid with every Me shortcut (Level, SVIP, Agency, Referral, Creator Center, Event Center, Item bag, Tasks, Fans group, Rankings, Videos, Post, Reseller for resellers); then Support, Feedback and Settings. The staff security card and the account-status notice stay. Nothing was removed.

## 0.46.2 — Fix: live updates joined before the login was ready

- Bug check, 10 Dec: the database logged "invalid column for filter user_id" about 100 times every 6 hours. Live updates (wallet balance, notifications, seat invites, room bans) joined the realtime connection before the login token was loaded, so the server saw a signed-out visitor and refused them; the app retried after 2 seconds, so they worked but started late. `useRealtime` now loads the token first, then joins.

## 0.46.1 — Loading screen from Canva

- Owner, 10 Dec ("use the loading screen from Canva too"): the loading screen is now the owner's Canva design (page 2 of "Zynalive logo and loading screen"): the glowing ring with the Z on black, "Z Y N A L I V E" and a cyan "Loading...", with a soft glow pulse. The same screen shows on the phone splash (the ring at the same size on black), in the app (`LaunchScreen`) and instantly on the website (`scripts/web-landing.mjs`). The old gift-sparkle loading screen and its pictures are removed. Images come from `scripts/logo-from-canva.py` (`assets/loading-ring.webp`, `assets/web-splash/loading-ring.webp`, `assets/splash-icon.png`).

## 0.46.0 — New logo from Canva

- Owner, 10 Dec ("update new zynalive logo that I made with canva"): every logo is now the owner's neon purple-to-blue Z in a glowing ring (Canva design "Zynalive logo and loading screen"): app icon, Android adaptive icon (foreground, background, monochrome), splash screen, favicon, the in-app and sign-in logo, the website's `logo.png` and the link-preview image (`og-image.png`, the ring with ZYNALIVE). The splash background is the logo's near-black navy (`#03020C`). Files are made by `python3 -I scripts/logo-from-canva.py <page1.png> <page2.png>` from the Canva PNG export; the master is `assets/logo-source.png`. The old "Ring Z" script (`scripts/make-logo.mjs`) and `assets/logo-mark.svg` are removed. Phones get the new icon with the next APK.

## 0.45.2 — Frontend security headers

- Owner, 10 Dec ("frontend security"): the website now tells browsers to always use https, allows only camera, microphone, fullscreen and picture-in-picture (location, payment, USB, Bluetooth and screen capture off), and keeps other pages from reaching into the app window. The update banner only opens https links. See SECURITY.md → "Website security headers".

## 0.45.1 — Fix: Me page crashed

- The Me page (and the staff portals) showed "Something went wrong … accessing supabase.auth.toJSON is not possible" after 0.45.0. The two-step status hook put the database client in its cache key, which can't be turned into text. Fixed.

## 0.45.0 — Free two-step verification on our own server

- Owner, 10 Dec ("own authenticator check"): Clerk's authenticator-app option needs a paid Clerk plan and Didit codes cost money, so two-step verification now runs on our own database, free. Staff set it up in Account management → Two-step verification with any authenticator app (Google Authenticator, Microsoft Authenticator, Authy) and get 10 backup codes. The admin console, agency portal and reseller center then ask for the code once per sign-in (valid 12 hours). Wrong codes are limited (10, then a 15-minute wait), codes can't be reused, and turning it off needs a code. Migration `20261210010000_staff_totp.sql`.

## 0.44.7 — Clearer two-step message

- Two-step verification showed Clerk's raw "This feature is not enabled on this instance" when the authenticator-app option is off in the Clerk dashboard. It now says two-step verification is not switched on yet. The owner turns it on in Clerk (Multi-factor → Authenticator application).

## 0.44.6 — Second floor stays open; slides away on return

- Owner, 9 Dec: pulling Home down past the line and letting go now keeps the event banner open on screen ("Tap to open · Swipe up to close") instead of jumping straight to the event page. Tapping the banner opens the event. Coming back from the event page, the banner slides up out of sight instead of vanishing. On the website, letting go of the pull no longer counts as a tap on the banner (the web has no drag-end events, so Home now watches touches and waits for scrolling to stop).

## 0.44.5 — Go live button on Home only

- Owner, 9 Dec: the floating "Go live +" button shows on Home only, not on Party, Messages or Me.

## 0.44.4 — Second floor fully hidden; Bigo-style header

- Owner, 9 Dec ("full hide it like this"): on phones the event banner could stay partly visible, because the page tried to tuck it away before it knew the screen height. It now waits until both heights are known, and the feed stays invisible until the banner is tucked away, so it never flashes or peeks. Pulling down still reveals it.
- Home's header is now a thin strip in the banner's blue with a curved gold bottom edge (white "Zynalive", gold search and bell), reaching up under the status bar, like Bigo.

## 0.44.3 — Second floor shows events

- Owner, 9 Dec ("banners for events, not for the host live grid"): the pull-down second floor on Home is now an event poster: the event running now (else the next one coming up) with its type, name and countdown over a gold trophy (a lightning bolt for PK leagues). Releasing opens that event; with no event it says "Zynalive Events" and opens the events list. The `/spotlight` page is removed, and the event card no longer repeats in the feed.

## 0.44.2 — Home banner becomes a pull-down "second floor"

- Owner, 9 Dec (Bigo style): the "Live Brighter Together" banner is hidden above Home's feed. Pull Home down to reveal it; a bobbing arrow says "Pull down to open", and past halfway it turns into "Release to open". Letting go there opens the full banner page (`/spotlight`): a big poster of the most-watched live host with **Watch** and the next top lives. Letting go earlier tucks the banner away again. Tapping the revealed banner also opens it.
- Home's pull-to-refresh is replaced by this; Home still refreshes on its own when you return to it and when lives start or end.

## 0.44.1 — Home: gifted hosts move up; floating Go live

- Owner, 9 Dec: the "Top hosts" row is removed.
- **Gifted hosts move up:** on Popular, when a host receives a gift (realtime), their card slides to first place with a pop, a gold glow and a "🎁 Gift" tag that fade out. The most recent gift goes first; a boost lasts 3 minutes, and changes are applied at most every 2 seconds so busy rooms can't make the grid jump on every gift. Reduce Motion skips the movement.
- **Go live** is now a round floating button at the bottom-right, above the tab bar, on every tab. The tab bar has four tabs: Home · Party · Messages · Me. Computers keep Go live in the left sidebar.

## 0.44.0 — Home: "Bold and lively" (owner's Canva pick S3)

- Owner, 9 Dec: picked S3 from three Canva options that keep the current sky-blue look. Home now has the bold "Zynalive" wordmark, a big blue **Live Brighter Together** banner showing the most-watched live host (tap to watch; with nobody live it opens Go live), a **Top hosts** row of round photos with pink, gold and blue rings (tap to watch), and pill-shaped feed tabs (Popular · Following · Nearby · New · Party; the chosen one is solid blue). The event and PK banners and the live grid follow.
- The tab bar's centre button is now a **Go live +** pill instead of a round camera button.

## 0.43.0 — Phone sign-in codes sent by Didit

- Owner, 9 Dec ("use Didit for phone OTP"): the phone sign-in code is now sent and checked by Didit, not Clerk. New Edge Function `phone-otp`: `send` asks Didit to text a code (SMS, sender name "Zynalive"); `verify` checks it with Didit, and only "Approved" for the same number continues. The server then finds the Clerk account with that number, or creates one for a new number (with a random `zl…` username if Clerk requires one), and returns a one-minute sign-in ticket, the same way ID login works.
- Same safety rules as ID login: staff, restricted and two-step accounts are refused; never says whether a number has an account; rate-limited per caller and per number on top of Didit's own limits.
- New service-role-only check `internal_user_sign_in_check(user)` (must-pass tests added).
- Needs: Didit phone verification turned on and credit in the Didit account (Didit refuses sends until the first top-up); `DIDIT_API_KEY` and `CLERK_SECRET_KEY` are already in Supabase secrets.

## 0.42.6 — Resend sends one-time codes only

- Owner, 9 Dec ("not emails, only OTP"): Resend now sends only emails that carry a one-time code (sign-up, sign-in and password-reset codes). Any other Clerk email is skipped, and the welcome email on sign-up is switched off.

## 0.42.5 — Code emails sent through Resend

- Owner, 9 Dec ("for OTP sending use Resend"): the `clerk-webhook` Edge Function now handles Clerk's `email.created` event. For every Clerk email template with **Delivered by Clerk** turned off (verification code, sign-in code, password reset), it sends Clerk's finished email through Resend instead. Templates Clerk still delivers are skipped, so nobody gets a code twice; a failed send returns 500 so Clerk retries, and the Svix delivery id is sent to Resend as the idempotency key so a retry never sends twice.
- Resend sends email only. SMS codes (phone sign-in) still come from Clerk.
- Needs: `RESEND_API_KEY` and `EMAIL_FROM` (a verified Resend sender) in Supabase secrets, the Clerk webhook subscribed to `email.created`, and Clerk delivery turned off for those templates.

## 0.42.4 — Pakistani phone numbers accepted however they're typed

- Owner, 9 Dec: Pakistani users who typed their number with the country code again (+92 0300…, 0092 300…, 92 300… in the number box) or without the leading 0 (300 1234567) got a wrong number sent to Clerk, so the code never arrived or sign-up failed. Phone sign-in and the "complete sign-up" phone field now turn all of these into +923001234567. Tests cover each format.

## 0.42.3 — Sign-up page removed

- Owner, 9 Dec: the email sign-up page is gone. New people join from the welcome page with Google, Apple or phone. The sign-in page no longer shows "New to Zynalive? Create account". Old links to /sign-up open the welcome page.
- Existing accounts are untouched; email sign-in and Forgot password still work.

## 0.42.2 — VIP privileges preview (owner's reference)

- Owner, 22 Nov ("like this"): under VIP Benefits, a big preview card shows the chosen benefit's picture, its name between ◆ marks and one short line. Below it, a row of small icons: tap one to see it; the chosen icon is gold-ringed, the others dimmed. Swipe the row for more.

## 0.42.1 — VIP benefits as small icons in one line

- Owner, 22 Nov: the VIP benefits are now small icons (56 px) with their names, in one horizontal line that you swipe sideways, instead of the 4-across grid.

## 0.42.0 — VIP tab remade (owner's picks: T1 benefits + T3 level animation)

- Owner, 22 Nov: the VIP tab is now drawn by the app instead of a picture. It has the VIP | SVIP header, your photo, name and level next to the VIP crown, and a **level carousel**: the chosen level is big and gently pulsing in the middle with smaller levels at the sides, and swiping or the arrows slide to the next level with a spring. Dots show where you are. Below are the **T1 benefits grid** (4 across, the last 3 centred, using the owner's icons), **Upgrade to VIP n** (opens the Purchase VIP window for the chosen level) and "N days of VIP n left" for members.
- Reduce Motion turns off the pulse and the spring. The SVIP tab is unchanged.

## 0.41.4 — VIP tab tidied (owner)

- Owner, 22 Nov: removed from the VIP tab the progress card ("Your VIP Progress", %, Total Coins Sent / Recharged and its line), the "VIP 1 · from 300 diamonds a month" line, the "No Ads Forever" tile (VIP Badge and Exclusive Privileges moved one place left) and the price pills under the level orbs. Prices show in the Purchase VIP window. Members still see "N days of VIP n left". The SVIP tab is unchanged.

## 0.41.3 — VIP prices (owner)

- Owner, 22 Nov: VIP prices in diamonds. 1 month / 3 months / 12 months: VIP 1 300 / 810 / 3,000 · VIP 2 700 / 1,890 / 7,000 · VIP 3 1,500 / 4,050 / 15,000 · VIP 4 3,000 / 8,100 / 30,000 · VIP 5 6,000 / 16,200 / 60,000 · VIP 6 12,000 / 32,400 / 120,000 · VIP 7 25,000 / 67,500 / 250,000.

## 0.41.2 — Purchase VIP: owner's pick V1

- Owner picked V1 "plan cards in a row" (22 Nov). Upgrade to VIP opens **Purchase VIP n**: 1 month · 3 months · 12 months cards side by side, each with its diamond price, the price per month and a green "Save %" tag. The chosen card glows gold (3 months by default). Below are the level's benefits and a gold **Purchase · price** button, which is the confirmation.
- Lengths with no price are hidden; a level above your Wealth level explains what's needed instead.

## 0.41.1 — VIP: 1, 3 or 12 months; Wealth level decides which VIP

- Owner, 22 Nov: VIP prices are in diamonds and sold for **1 month, 3 months or 12 months**. Tapping Upgrade to VIP opens the three choices for the chosen level, with the saving for longer plans.
- **Wealth level decides which VIP you can buy:** Wealth level 1–9 can buy VIP 1, level 10+ VIP 2, 20+ VIP 3, 30+ VIP 4, 40+ VIP 5, 45+ VIP 6 and 50 VIP 7. Higher orbs show a lock and the level needed, and the server refuses the purchase too.
- Prices and the Wealth steps are the owner's (`vip_shop`); every price starts empty, so nothing is on sale until the owner sets it.

## 0.41.0 — VIP is bought; SVIP is earned by recharging or sending

- Owner, 22 Nov: "user buy VIP, but SVIP they need to recharge diamonds or send diamonds".
- **VIP 1–7 are bought with diamonds** from the wallet. On the VIP tab you tap a level orb (each shows its price, or "Soon"), then Upgrade to VIP. It lasts 30 days; buying the same level again adds the days. Prices and days are the owner's (`platform_settings.vip_shop`), and every level starts **not on sale** until the owner sets a price. Purchases are charged once per tap, even if the network retries, and the diamonds are booked to the platform ledger.
- **SVIP 1–7** come from diamonds recharged **or** sent in gifts, whichever is higher, on the 20K–140K steps. SVIP frames use the same rule.
- VIP no longer comes from recharging.

## 0.40.0 — VIP & SVIP page: the owner's own design

- Owner, 22 Nov: "I want this, don't make it again, and remove the old one." The VIP page is now the owner's two pictures (VIP and SVIP tabs), with the sample name, photo and numbers cleaned out. The app writes the live data in the same places: your photo in the gold frame, name, level, progress %, total sent and recharged, the progress bar, "you need … more", the level orbs (one per level, from the server) and your totals under the Upgrade button.
- **VIP 1–7** now come from the coins you have recharged (bought in the app or from an official reseller, minus refunds and chargebacks). **SVIP 1–7** come from the coins you have sent in gifts. VIP uses the same thresholds as SVIP (20K–140K) until the owner sets its own.
- Upgrade to VIP opens the Wallet; Upgrade to SVIP goes to the lives to send gifts.
- The old monthly VIP membership page is removed. Its server side stays so the one existing member can still manage their subscription; it was never on sale.
- The Me menu item now reads "VIP / SVIP".

## 0.39.1 — SVIP: 7 levels, 20,000 coins apart

- Owner, 22 Nov: SVIP now has 7 levels instead of 10. They unlock at 20,000 · 40,000 · 60,000 · 80,000 · 100,000 · 120,000 · 140,000 coins sent in gifts. SVIP frames still need SVIP 1.

## 0.39.0 — SVIP levels 1–10; SVIP frames locked until SVIP

- Owner, 22 Nov: SVIP is now earned by the coins you have sent in gifts, in 10 levels: SVIP 1 at 20,000 · 2 at 100,000 · 3 at 500,000 · 4 at 1,000,000 · 5 at 5,000,000 · 6 at 10,000,000 · 7 at 50,000,000 · 8 at 100,000,000 · 9 at 500,000,000 · 10 at 1,000,000,000. Gifts that were refunded or charged back don't count.
- The seven frames from the owner's second sheet need SVIP 1. The frame shop shows a lock with "SVIP 1", and the server refuses the purchase until the buyer reaches it.
- The monthly VIP membership is unchanged.

## 0.38.1 — Seven more picture frames (owner's second sheet)

- Owner, 22 Nov: the seven frames from the second sheet are now frames too: VIP Gold Wings, VIP Violet, SVIP Gold Wings, SVIP Roses, VIP Fire Wings, SVIP Headphones and Zynalive Gold. Like the first five, they are off sale at a placeholder price of 1 until the owner sets a price in Admin → Frames.
- The rest of that sheet is saved in `assets/owner-kit/`: VIP/SVIP emblems, entry cards (cars, city, yacht, helicopter, jet, throne), VIP/SVIP gift boxes and crowns, Mysterious Man badges, the Party Room, Live Legend, Top Host, Super Star, Royal Member, Dream Big and Lucky ID badges, VIP/SVIP Member badges, two cars, and the dragon, phoenix and castle.

## 0.38.0 — Picture frames from the owner's artwork

- Owner, 22 Nov: "install these, not any other". The five frames from the owner's sheet (VIP Rose, Butterfly, Golden Wings, Hearts & Rose, Headphones) are now real profile frames. They show around the photo everywhere frames show: profile, mini profile, live and party rooms, and the frame shop. The crown sits above the photo and the ZYNALIVE ribbon below it.
- They start **off sale** with a placeholder price of 1. The owner sets each price in Admin → Frames and turns it on.
- The owner's other artwork (cars, party cards, VIP/SVIP cards, badges, Follow Me / Join Now) is saved in `assets/owner-kit/` for the next steps.

## 0.37.13 — Party host: no Requests / End party buttons

- Owner, 22 Nov: the big "Requests" and "End party" buttons under the chat are removed.
  - **Seat requests:** a people icon next to the mic, with a red count of people waiting. Tapping it opens the same list.
  - **Ending the party:** the X at the top, as before. If the room can't connect, a separate End party button still appears so the host can always end it.
- People on a seat still have "Leave seat".

## 0.37.12 — Party header and host tile cleaned up

- Owner, 22 Nov:
  - the "Video party · 3/5 seats" line under the room title is removed, in voice parties too;
  - the red LIVE badge on the host's video tile is removed.

## 0.37.11 — Multi-guest camera grid edge to edge

- Owner, 22 Nov: the video party's camera grid now uses 100% of the screen width, edge to edge with no side gaps. The 80% zoom-out was undone.

## 0.37.9 — Multi-guest rooms: 5 seats; empty (+) seats always on screen

- Owner, 22 Nov:
  - Video (multi-guest) parties now have **5 guest seats** instead of 6, so the host's big tile and the seats fill a neat 3 × 3 grid. This is set in `private.party_capacity`, `20261122010000_video_party_5_seats.sql` (applied live), and the party tab now says "you + up to 5 guests".
  - Anyone already on a 6th seat keeps it until they leave.
- The seat area is never cut off any more, so every empty "+ Tap to join" seat is always fully on screen, even on small phones. The chat takes the space that's left.
- Test `97_party_rooms.sql` now checks 5 seats.

## 0.37.8 — Games in audio rooms

- Owner, 22 Nov: "Games are also wiring in audio broad and video broad".
  - **Video lives already had games:** the viewer's Games button and the host's dock.
  - **Audio (party) rooms now have them too:** a Games button for everyone (host, people on seats and viewers). It opens the same Game center and the X·Y·Z game panel.
- While the game is open, the room's chat moves up above it, as in live rooms.

## 0.37.7 — "✋ Join" seat button in party rooms

- Owner, 22 Nov: party room viewers get a "✋ Join" button (`JoinSeatButton`) next to the 3D Gift. It has a waving hand and twinkling sparkles; the motion stops when the phone asks for reduced motion.
- Tapping it asks for a seat; the button turns gold with "Asked", and tapping again cancels.
- Once you're on a seat, the button goes away and your mic button shows instead, to mute and unmute yourself.
- It replaces the full-width "Ask for a seat" button. Solo live rooms are unchanged.

## 0.37.6 — The 3D present everywhere, and a matching 3D Chat bubble

- Owner, 21 Nov: "Change chat button same like gift button" and "I want to see this gift button everywhere".
- New shared `Object3DButton`: a floating 3D present (G3), or a matching teal chat bubble with gold dots (`assets/ui/chat-bubble.png`), with sparkles and a gold glow.
- Used in four places:
  - **profile:** Chat and Gift;
  - **live room:** the viewer's Gift button;
  - **party room:** the Gift button;
  - **host's dock during a PK:** gift your opponent.

## 0.37.5 — Profile buttons: RB5 "Gold & navy metal" with the G3 floating present

- Owner, 21 Nov: the profile action bar is a dark navy panel with:
  - a navy **Follow** pill with a polished gold rim and gold text, which turns polished silver with "✓ Following";
  - a silver metal **Chat** button;
  - a **Gift** button that is a floating 3D present (teal box, gold ribbon, sparkles, gold glow; `assets/ui/gift-present.png`). It shows only while they're live.
- The rest of the profile page stays light.

## 0.37.4 — Social profile action bar (owner's pick P1, without Join)

- Owner, 21 Nov: the bottom bar of someone's profile has:
  - a big blue "+ Follow" pill, which turns into a white "✓ Following";
  - a round Chat button;
  - a round gold Gift button, shown only while they're live because it opens their live.
- Each round button has a small label under it.
- Joining the fan club stays on the Fan club card.

## 0.37.3 — Social profile: four numbers back, no "LIVE · watching" label

- Owner, 21 Nov:
  - The "LIVE · 12K watching" label at the top of the photo is removed. The red LIVE button next to the badges stays.
  - The numbers row is back to **Followers · Following · Beans · Diamonds** (diamonds sent). Before it showed Fans / Following / Sent, and Beans only for hosts.

## 0.37.2 — Country owner tag on social and mini profiles

- Owner, 21 Nov: the M9 tag ("PK Owner") now shows on the social profile page and the mini profile (the card that opens in live rooms) for **anyone who runs an active agency with a country**, whatever their account role. Before, it showed only for agency-owner accounts, so the platform owner's own agency showed nothing.
- Room cards and the Me page are unchanged.

## 0.37.1 — No cookie banner on the website

- Owner, 21 Nov: the "Cookies on Zynalive" banner is removed (it only ever showed on the website, never in the phone app).
- Website analytics now stays **off** for everyone unless they turn on Usage analytics in Settings → Privacy.
- Sign-in cookies are strictly necessary and need no banner.
- The phone app is unchanged: analytics is on, with an off switch in Settings → Privacy.

## 0.37.0 — Country owner tag (owner's pick C2 "Navy crown", colour M9)

- Owner, 21 Nov: agency owners show a country tag instead of the plain gold "Agency owner" tag: a round flag, a gold crown and "PK Owner".
  - Each country has its own colour: Pakistan emerald, India orange, Bangladesh red, Nigeria teal. Other countries get navy with a globe.
  - Where it shows: profile cards, profile pages, live room cards and the Me page (`CountryOwnerTag`, `RoleBadges`).
  - Flags are small images in `assets/flags/` (no emoji).
- **Country:** each agency has a country (`agencies.country`, `20261121030000_agency_country.sql`, applied live).
  - Only the owner sets it, in the owner panel → Agencies → "Owner tag" PK / IN / BD / NG; tap again to clear. Agency owners can't change it.
  - Existing agencies started from their owner's profile country.
  - `agency_owner_country(user)` (signed-in users) returns the tag of an active agency's owner. A suspended agency shows no tag.
- Tests in `10_must_pass.sql`:
  - an agency owner can't set their own country;
  - only 2-letter codes are accepted;
  - only owners get a tag;
  - a suspended agency shows none;
  - no direct writes to the column.

## 0.36.2 — JazzCash & Easypaisa page (owner's pick RS3 "Dark glass")

- Owner, 21 Nov: the page behind the wallet's JazzCash & Easypaisa banner (`/resellers`) is redesigned. It now has:
  - a dark glass look with JazzCash and Easypaisa labels;
  - a big "30% OFF" headline (the best real reseller discount);
  - a "Your Zynalive ID · Copy" card (new `expo-clipboard`, Expo's own module; needs a new APK on phones);
  - glass reseller cards with name, tick, ID, note, "% off" and a WhatsApp button (the message already contains your ID);
  - the safety note.
- **Wiring:** the wallet banner reads the listed resellers (`list_resellers`). It shows their best real discount, falls back to "Pay with official resellers" when none gives one, and is hidden when no reseller is listed. As before, it appears only where paying outside the store is allowed (website and the APK you share).

## 0.36.1 — Diamonds on one page (owner's pick X3)

- Owner, 21 Nov: the three diamond pages (wallet, amount, pay with) are now one page, X3 from Figma "Wallet — R2 mixed with your screenshot".
- **Tabs and balance:** underlined Diamonds / Beans tabs, then a blue "Current diamonds" card.
- **Reseller banner:** a teal "JazzCash & Easypaisa · 30% OFF with official resellers" banner that opens the reseller list.
- **Diamond recharge card:**
  - Tiles three across. The popular pack is selected first and marked "Popular".
  - "Best value" marks the pack with the lowest price per diamond.
  - Card / JazzCash / Easypaisa "Pay with" chips. In the phone app the first chip shows Google Play or App Store.
- **Pay button:** a big "Get 💎 10,000 · Total Rs 2,699" button stays at the bottom. With JazzCash or Easypaisa chosen, it becomes "Pay with JazzCash" and opens the resellers.
- After paying, the "Diamonds added!" page still shows the new balance. It appears only for a purchase started on this page.
- History is the receipt icon at the top right.
- Withdrawing beans stays step by step (0.36.0).
- Owner, 21 Nov (later): the "Pay with" chips are removed. The wallet page takes cards only (Google Play / App Store in the phone app). JazzCash and Easypaisa are reached only through the reseller banner, which now ends in a right arrow instead of "Open".

## 0.36.0 — Wallet step by step (owner's pick W1 "Stepper bar")

- Owner, 21 Nov: "(Diamond and earning) in the wallet but in many pages step by step". The wallet now has **Diamonds / Beans** tabs. The Beans tab is shown to hosts and to anyone who has earned beans.
- **Buying diamonds** is three pages, each with a 3-part progress bar at the top:
  1. Amount: the packs as a list.
  2. Pay with: card or Google Play / App Store, or JazzCash / Easypaisa through a reseller.
  3. Done: "Waiting for payment confirmation", then "Diamonds added!" with the new balance.
  - The wallet page itself shows the balance, a Buy diamonds button and recent activity (History has everything).
- **Withdrawing beans** is three pages after the balance page:
  1. Amount: quick 10,000 / 25,000 / All, and what you get in rupees.
  2. Account: Easypaisa, JazzCash or bank, with your last account filled in.
  3. Review: beans, rupees, fee and account, then the phone code check as before.
- `/earnings` still opens the same withdraw flow on its own, for notifications, the host dashboard and the agency center. `/wallet?tab=earnings` opens the Beans tab.
- The header back arrow and Android's back button go to the previous step.
- New shared parts: `src/components/StepFlow.tsx` (step bar, question, choice rows) and `src/components/EarningsFlow.tsx`.
- No change to prices, rates or the server: the same checkout, store and `request_withdrawal` calls are used.

## 0.35.0 — Agency center redesign (owner's pick AG6 "Midnight gold")

- Owner, 21 Nov: the agency portal is now the AG6 design from Figma "Agency center — 3 options". It has a black-and-gold look, a gold commission ring, and three tabs.
  - **Make Money:**
    - Today's host earnings, the last 30 days' commission and all-time host earnings.
    - A gold Withdraw button (owner only).
    - Earning tools: Add host, Share code, Diamonds, Recharge link, Withdraw and Support.
    - The permanent agency code and the recharge link.
  - **Manage:**
    - My hosts, Live now and To review.
    - Hosts ranked 1, 2, 3… and applications.
    - The agency diamond balance (send and history) and the commission card.
  - **Data** (owner and managers only):
    - 7 / 30 / 90 days.
    - Commission paid.
    - A daily bar chart of host earnings.
    - Host earnings and cash-outs.
    - Host data: new hosts, hosts with income, live time and in review.
- New read-only RPC `agency_stats(agency, days)` (`20261121020000_agency_stats.sql`, applied live). The ring shows the real rate: agency Rs per bean ÷ host Rs per bean (4% today).
- The staff account security card (agency center, Me page, reseller center) is shown only while the password or two-step verification is missing. Once both are on, it is hidden (owner, 21 Nov).
- Not built, because they don't exist yet: agency ranking, rewards, sub-agents and base salary.

## 0.34.1 — New loading page (owner's pick LP5 "Gift sparkle")

- Owner, 21 Nov: the loading page is LP5 from Figma "Loading page — 3 more options".
  - A navy-to-teal background with the 3D gifts (rose, crown, ring, teddy, heart, diamond, treasure chest) floating gently around the logo.
  - Twinkling sparkles, "zyna" in white and "live" in gold, and "Unwrapping the fun…".
- The same design is used in both places:
  - The instant HTML screen in `app.html` (`scripts/web-landing.mjs`), with small inlined copies of the pictures in `assets/web-splash/`. It is still under 0.15 s to first view on a simulated 4G phone.
  - The app's loading screen (`LaunchScreen`), on phones and once the website's app starts.
- The colours in between match: the phone's first splash and the moment while fonts load are now navy (#0B1E4A).
- Motion stops when the phone asks for reduced motion.

## 0.34.0 — Website loads in under a second

- Owner, 21 Nov: "1 second to load a page". Measured on a simulated 4G phone with a slower processor: the first screen now appears after about **0.1 s** instead of about **1.9 s**.
- **Instant loading screen:** `app.html` carries the logo (an 8 KB copy, `assets/web-splash-logo.webp`), the name and "Live rooms are on now" in plain HTML/CSS (`scripts/web-landing.mjs`). It shows before any app code runs; React then replaces it with the matching loading page. While fonts load, the app also shows the same dark colour, so nothing flashes light.
- **Less code before the page starts:** the shared startup code dropped from 2.4 MB to 1.5 MB (637 → 391 KB compressed).
  - Sentry error reporting (`src/lib/sentry.web.ts`) loads after the page is idle; calls made before that are kept and sent later.
  - PostHog analytics (`src/lib/posthog.web.tsx`) loads only after the page is idle and only if the visitor allowed analytics.
  - The phone app is unchanged (`sentry.ts`, `posthog.ts`).
- **Faster first requests:** `app.html` tells the browser to connect early to Supabase and Clerk (`preconnect`).
- **Repeat visits:** pictures and fonts under `/assets` (unique file names) are now kept by browsers for a year (`vercel.json`), like the code already was.

## 0.33.0 — Sign in with Zynalive ID + password (owner's pick I1)

- Owner, 21 Nov: a new page (`/id-login`, Figma "ID login" → I1 "Classic card", with the tip and the "No ID yet?" line removed). It has **Zynalive ID**, **ID password** and **Sign in** (Forgot password removed, owner 21 Nov).
- The start page has a blue round **ID** icon next to Phone. The Forgot password icon was removed (owner, 21 Nov); resetting a password stays on the email login page.
- How it works:
  1. The `id-sign-in` Edge Function (no JWT; rate-limited to 20 tries per 15 minutes per caller and 8 per ID, failing closed) looks the ID up with `internal_id_sign_in_lookup` (service role only; migration `20261121010000_id_sign_in.sql`).
  2. Clerk checks the password (`verify_password`).
  3. Only then the function returns a one-minute Clerk sign-in ticket, which the app redeems.
- Unknown IDs and wrong passwords get the same answer. Staff accounts, restricted accounts and accounts with two-step verification are refused, and are told why only after the right password. A ticket would skip the second step, so staff keep the staff sign-in.
- People who signed up with Google, Apple or phone have no password yet. They can add one in Settings → Account management, then use their ID.
- Tests: `10_must_pass.sql` (clients can't call the lookup; staff refused; unknown IDs refused).

## 0.32.2 — Phone as a round icon

- Owner, 21 Nov: on the start page, the **Sign in with Phone** pill is gone. A round teal **Phone** icon takes the place of "New account" (next to Forgot password) and shows "Last used" when phone was used last.
- The pills are now Google (white), **Email** (teal) and Apple (white).
- New accounts are still made from the email login ("Create account") or by entering a new number on the phone page.

## 0.32.1 — Separate sign-in pages again

- Owner, 20 Nov: "more pages, not one page". Signing in is split into separate pages again:
  - **Start page** (`/welcome`): logo, then big Sign in with Google (white), **Phone** (teal), **Email** (white) and Apple (white, iPhone and web only) with "Last used", OR, round New account / Forgot password, and the 18+ line.
  - **Email login** (`/sign-in`): "Welcome back" with email and password. Its back button returns to the start page.
  - **Phone** (`/phone`), **Sign up** (`/sign-up`) and **Forgot password** pages, each on the same live-card background.
- The merged Google/Apple block above "Welcome back" is removed.

## 0.32.0 — Optional sign-in with phone number

- Owner, 20 Nov: users can sign up or sign in with a phone number, but it is never required.
- The login has a teal **Sign in with Phone** button between Google and Apple. It opens `/phone`:
  - the country code (+92 by default, editable) and the number;
  - **Send code**, then the 6-digit SMS code.
- A number that already has an account signs in. A new number creates the account, and Clerk asks on `/complete-sign-up` for anything else it requires. "Last used" remembers phone too.
- `src/lib/phone.ts` `toE164()` turns "+92" and "0300 1234567" into "+923001234567" (tests in `src/lib/__tests__/phone.test.ts`).
- **Needs Clerk:** in User & authentication → Phone, turn on sign-up and sign-in with phone (SMS code) and leave "Required" off. SMS costs apply in Production. Until then the button shows "Phone codes are not turned on".
- Staff portals don't offer phone sign-in.

## 0.31.2 — Google / Apple above "Welcome back"

- Owner, 20 Nov: the reference's sign-in buttons are merged into the login page, above the "Welcome back" card:
  - "Sign in to go live, chat and send gifts";
  - big white **Sign in with Google** and **Sign in with Apple** pills (Apple on iPhone and web only) with a gold "Last used" tag;
  - **OR**, then the email card.
- `/welcome` opens this page again. Its separate first screen is gone. The small Google/Apple buttons inside the card are removed (they're above it now).

## 0.31.1 — First sign-in screen is back, in the reference's style

- Owner, 20 Nov: signed-out users first see the reference's layout on the D4 live-card background:
  - the glowing logo, "zynalive" and the tagline;
  - "Sign in to go live, chat and send gifts";
  - big pills: **Sign in with Google** (white), **Sign in with Email** (teal) and **Sign in with Apple** (white, iPhone and web only), with a gold "Last used" tag on the method used last time;
  - OR, then round **New account** and **Forgot password** buttons;
  - the 18+ Terms of use and Privacy Policy line.
- Email opens the D4 login. Its back button returns here. Google/Apple sign-in notices show on this screen again.
- Not added: phone, Facebook, X and VK sign-in. They need the owner's decision and setting up in Clerk first.

## 0.31.0 — New loading, login and sign-up (owner's pick D4 · P1)

- Owner, 20 Nov: the design is D4 "Live room cards", with the form in the centre (P1). It is in Figma under "Loading + login + sign up — 3 options".
- **Loading page** (`LaunchScreen`): dimmed live-room cards (`LiveCardWall`: photo, LIVE, viewers, title, host) behind the app icon with a blue glow, "zynalive" and a "Live rooms are on now" pill. The native splash is now dark (#020617) so it flows into it.
- **Login, sign-up, forgot password and the other sign-in steps** (`AuthShell`):
  - Layout: the same card wall under a dark veil, the logo in a glass pill, and one centred glass card. The title and subtitle are centred.
  - Order: fields, then the main button, "or", and white Google / Apple buttons side by side (Apple isn't offered on Android).
  - These pages always use the dark palette (`ForceDark` in `src/lib/theme.ts`), whatever the app look is.
- The login also shows the "sign-in didn't finish" notices.
- The card pictures are the made-up people already bundled for the loading page (`assets/launch`), so nothing loads from the network before sign-in.
- Not changed: the staff sign-in on admin., agency. and reseller. (its own design), and the sign-up fields (email and password; the design's Name field is not added).

## 0.30.2 — Hosts gift their PK opponent

- Owner, 20 Nov: during a live PK battle, the host's bottom bar shows a teal gift button. It opens the glass gift panel with the opponent as the receiver (their name, tagged "Opponent").
- The gift is a normal `send_gift` on the opponent's room, paid from the host's own diamonds. The usual server checks apply (balance, frozen wallet, bans), and it counts toward the opponent's PK score and earnings like any viewer's gift.
- The button only shows while the battle is live.

## 0.30.1 — Gift to the PK opponent

- Owner, 20 Nov: the close arrow on the gift panel is removed; tap above the panel to close it.
- During a live PK battle, the top of the gift panel shows the host's name on the left, **All** in the centre and the opponent's name in the right corner.
  - Host is the room you are watching, Opponent is the other host, and All sends the same gift to both.
  - All costs the price twice, and the total and the "not enough diamonds" check include that.
  - Each gift is a normal `send_gift` on that host's room, so every server check, the split and the PK score work as before.
  - If an All send fails halfway, retrying finishes it without charging the first gift again (the second gift has its own key, derived from the first).
- The host and opponent pills and the All button are compact: 38 px tall, with a small photo and 13 px names.
- Without a PK, only the host pill shows. When the battle ends, gifts go to the room's host again.

## 0.30.0 — Glass gift panel (owner's pick F, merged)

- Owner, 20 Nov: the gift panel uses option F, "Floating glass cards", from Figma "Gift panel — glass options", with the tabs, categories and gifts merged into one card.
- There is no solid panel. Three dark glass cards float over the live video, with teal accents:
  - who receives the gift;
  - one card holding the tabs, categories with Price sorting, and the gift grid;
  - the bottom bar (balance, quantities, teal Send).
- iPhone and web blur the video behind the glass. Android has no backdrop blur, so its glass is a little darker to keep text readable.
- Owner, 20 Nov (later): the glass bar behind the host row is gone. Only the host pill and a round close button float over the video.
- Owner, 20 Nov (later): the quick amounts are 1 · 10 · 99. The 188 and 999 buttons are replaced by the edit (pencil) button, which lets you type any amount from 1 to 999. The amounts and the pencil are spread evenly across the bar, with no gap before Send.
- Sending is unchanged.

## 0.29.1 — Gift panel tabs

- Owner, 20 Nov: the gift panel tabs are Popular · Recent · Activity · Fun · Treasure box · Family gifts · Privilege · Custom · SVIP (they scroll sideways).
- New column `gift_catalog.section` (migration `20261120020000_gift_sections.sql`, applied live). Each tab other than Popular and Recent lists the gifts whose section names it.
- Fun starts with the Animals, Party, Music, Neon and Magic gifts (28 gifts).
- Activity, Treasure box, Family gifts, Privilege, Custom and SVIP show "New gifts are coming here soon" until the owner picks their gifts. Who may send Family, Privilege and SVIP gifts is not enforced yet; that will be a server check in `send_gift` when those gifts are added.

## 0.29.0 — Gift panel in the reference layout

- Owner, 20 Nov: the gift panel in live and party rooms follows the layout of the reference screenshot, with Zynalive's own gift pictures (no other app's artwork or names).
  - At the top, who receives the gift (host photo, name, "Host" tag in a gold outline).
  - Popular / Recent tabs, then category chips (All, Love, Animals, Luxury, Royal …) with Price sorting (low→high, high→low, off). Recent shows the gifts you sent lately.
  - A 4-column grid of large gift pictures with the name and diamond price; the chosen gift is boxed.
  - The bottom bar has three parts:
    - your balance (tap to recharge);
    - quantities 1 · 10 · 99 · 188 · 999, plus a pencil to type any number from 1 to 999;
    - a teal Send button.
- Item bag button opens the Item bag. Sending is unchanged (`send_gift`, the server still checks the price and balance and allows at most 999).

## 0.28.0 — Settings: Device manager, Video quality, Dark mode

- Owner, 20 Nov: Settings follows the layout of the reference screenshot.
  - **Account:** Privacy, Blocked accounts, Account management, Device manager.
  - **App:** Notifications, Video quality, Dark mode.
  - Then About, This device, and Sign out, as before.
- **Device manager** (`/account/devices`) is a page of its own: the list of signed-in phones and computers, moved out of Account management, with Sign out for each other device.
- **Video quality:**
  - The choices are Auto (recommended), High and Data saver. The setting is saved on the device (`src/lib/preferences.ts`).
  - The live players (LiveStage, PartyStage, app and web) use it for LiveKit adaptive streaming:
    - High always downloads the full-size video;
    - Data saver downloads smaller layers;
    - Auto picks a size from the screen, as before.
- **Dark mode:**
  - The choices are Light (default), Dark and Use phone setting.
  - Dark switches everyday screens to the dark aurora palette (`alt` in the `daylight` preset; `useIsDark()` / `useTheme()` in `src/lib/theme.ts`). Status bars follow.
  - Live rooms always stay dark.

## 0.27.2 — APK uses the same login as the website

- Bug fix (20 Nov): the APK was built with the publishable key of a different Clerk development instance (`alert-pika-3686`) than the website and the database use (`peaceful-aphid-8430`). Accounts made in the APK lived in a Clerk instance the database doesn't trust, so APK sign-ups got stuck or saw errors. `.github/apk-public.env` now uses the `peaceful-aphid-8430` key; the app and website share one user list. Both move to Clerk Production together later.

## 0.27.1 — Settings without the profile card

- Owner, 20 Nov: the name and ID card (photo, name, "ID … · PK", Edit) is removed from the top of Settings. Profile editing stays on the Me page.

## 0.27.0 — Clean Daylight look (owner's pick C)

- Owner, 20 Nov: the whole app switches to design C, "Clean Daylight" (Figma "App redesign — 3 options" → Option C).
  - Light #F4F6FB pages, white cards and #2563EB blue buttons, with real icons (no emoji).
  - Live rooms, PK and party rooms stay dark.
  - New theme preset `daylight` in `src/lib/theme.ts`, set in `brands/zynalive/brand.json`.
- Live cards without a cover photo are now a dark blue/teal gradient, so their white text stays readable on the light Home.
- Checked on 48 pages with screenshots. The SVIP page keeps its dark premium look for now.

## 0.26.1 — Support phone

- Owner, 20 Nov: the Support page has a "Talk to us" card with the owner's number (+44 7918 100831) and a WhatsApp button (the Call button was removed at the owner's request). The number lives in `brands/zynalive/brand.json` → `supportPhone`.

## 0.26.0 — Staff sign-in page (owner's pick B)

- Owner, 20 Nov: admin., agency. and reseller.zynalive.com get their own sign-in page, "B · Split screen, black and gold" (Figma "Staff login — options"). A gold brand panel names the portal and lists what's inside; on phones it shrinks to a header. Staff use their existing Zynalive account (email or phone + password), then the 6-digit authenticator code (with a 30-second countdown) or a backup code, and land in their own portal. No sign-up, no Google/Apple and no self-service reset there. `src/components/StaffSignIn.tsx`, shown by `(auth)/sign-in` on portal addresses.

## 0.25.3 — Security card for agency and reseller staff

- Owner, 20 Nov: agency staff, resellers and admins see a security card on the Me page in the app, showing Password and Two-step verification with Create / Set up / Manage buttons. In the app, staff open their portals on the website, so the portal's gate alone never reached them there. The same card sits at the top of the agency portal and reseller center.

## 0.25.2 — Live chat text a little smaller

- Owner, 20 Nov: live chat messages 15 px (17 px was too big; 14 px before), names 13 px, photos 30 px, joined and moderation lines 13 px.

## 0.25.1 — Host welcome and bigger live chat

- Owner, 20 Nov: when a viewer joins, the host's chat automatically says "welcome~@Name". It goes out once per name per live, at most one every 3 seconds; Tools → Newcomers uses the same words.
- Live chat is bigger: messages 17 px (was 14), names 14 px, photos 34 px, and the joined and moderation lines 15 px.

## 0.25.0 — Staff password + two-step verification

- Owner, 20 Nov: admins, agency staff and resellers need a password and an authenticator app to open the admin console, agency portal and reseller center.
  - New screen: Account management → Two-step verification (set up with an authenticator app, backup codes, turn off).
  - The database can enforce it too (`staff_two_step` switch, off until the owner turns it on). Migration `20261120010000_staff_two_step.sql`, must-pass tests added.

## 0.24.2 — Me page counts order

- Owner, 20 Nov: the counts under your name read Friends · Followers · Following (was Friends · Following · Followers), the same order as the connections tabs.

## Docs — target hosting plan

- Owner, 19 Nov: plan for Cloudflare → AWS load balancer → Next.js servers → GraphQL API → Redis + Supabase Postgres + Amazon IVS, in 10 steps with cost drivers, risks and owner decisions (docs/MIGRATION_PLAN.md → Target hosting plan). No code or hosting changed.

## 0.24.0 — No emoji, real gift pictures, games in the host's live

- Owner, 19 Nov: "remove all emoji and insert real icons".
  - Gifts show their 3D pictures (`assets/gifts/g01–g70.webp`, keyed by `gift_catalog.image`, drawn by `GiftIcon`) in the gift sheet, gift toasts, the big-gift moment, event pages and the admin catalog. Gifts without a picture get a plain gift icon.
  - Text emoji replaced by Ionicons or plain words: joined line, fan tag in chat, admin briefing and checks, slips, account providers, empty chat, verified screen, host welcome message.
  - Country flags are gone: profiles and settings show the country name or code.
  - Live stickers saved as emoji are drawn as icons.
  - Playing-card suits in X·Y·Z stay: they are the cards themselves.
  - Messages people type themselves are not changed.
- Owner, 19 Nov: "merge game into host live". The host dock has a Games button that opens the Game Center and the X·Y·Z panel in the host's own live (same rules as viewers: real diamonds, 18+).
- Messages: "Back to chats" is now a 44 px round back button.

## 0.23.4 — Live timer pauses with the live

- Owner, 19 Nov: while a live is paused (no-face pause), the LIVE timer stops, and paused time is left out of the live summary, Creator Center hours (today, week, history), the daily "Go live" task and the host's total live time. Migration `20261119060000_live_pause_time.sql`, tests added.

## 0.23.3 — The live ends when the host leaves the app

- Owner, 19 Nov: when the host closes or swipes away the app (or their connection is gone for good), the live ends at once on the server instead of viewers seeing "The live is paused". A quick reconnect (new connection within 5 seconds) doesn't end it. Coming back to the app, the host goes straight to the live summary. Migration `20261119050000_end_live_when_host_leaves.sql`, tests added.

## 0.23.2 — 70-gift list (database)

- `gift_catalog` now holds the 70 gifts from the Gift price list (prices as in the PDF), each with a `category` (Love, Luxury, Rides, Party, Animals, Space, Magic, Royal, Music, Neon, Legend) and an `image` key g01–g70 for the 3D pictures. Rose, Heart, Crown → Gold Crown, Rocket, Palace → Magic Castle and Galaxy keep their ids (past gifts stay linked); Chai and Star are switched off, not deleted. Migration `20261119040000_gift_catalog_70.sql`.

## 0.23.1 — zynalive.com/downloadapk

- New short link **zynalive.com/downloadapk**: always the newest Android APK (the latest release of the public repo `Shahriyarkhan84-gif/zynalive-download`, file `zynalive.apk`, published by the APK workflow). Works once that repo exists and the repo secret `DOWNLOAD_REPO_TOKEN` is set.

## 0.23.0 — X · Y · Z game with real diamonds, vertical history

- **Owner decision (19 Nov), after a warning about Google Play / App Store gambling rules and Pakistani law:** the game is played with real Zynalive diamonds. Bets leave the wallet and wins (2.9x) come back to it; both show in the wallet history. Under-18s, restricted accounts and frozen wallets can't play. Bets made with the old free points are never paid in diamonds.
- "⭐ Points" is now **Diamonds** (tap to recharge); chips, seat totals and your bet show a diamond.
- The Zyna AI robot badge is removed from the game.
- History is now a vertical **Record** (owner's reference, 19 Nov): X · Y · Z columns, one row per round with **Win** or **Fail** on every seat, newest on top with a NEW tag, last 20 rounds; the seat you bet on has a white ring.
- Migration `20261119030000_xyz_diamonds.sql`; database tests updated.

## 0.22.2 — Fix: live updates could stop until the app was restarted

- Found in the server logs (18 Nov, 20:45 and 21:15 UTC: 73 refusals "invalid column for filter recipient_id / user_id"): when a screen subscribed to live updates before the login token was ready, the server treated it as signed out and refused the subscription. Unread message badges, notifications, wallet balance, kicks and guest invites then stopped updating until the app was reopened. Live updates now join again with a fresh token (after 2 s, 4 s, 8 s … up to a minute). Test added.

## 0.22.1 — Live-room rules: mute, kick, block and chat

- **Mute** and **Kick** now last until the live ends (no more 10 minutes / 1 hour); the next live starts clean.
- **Block** lasts until the host unblocks: new "Blocked in my live" list with **Unblock** in Creator Center.
- **Chat** stays on screen for the whole live (up to the latest 300 messages) and the next live starts with an empty chat; earlier lives' messages are no longer shown in the room (kept privately for reports and safety reviews).
- Migration `20261119020000_live_session_rules.sql` with must-pass tests.

## 0.22.0 — Mini profile card, design D, with voice/video invite

- The card you get by tapping someone in a live is now design D · Photo cover sheet (picked 19 Nov): their photo fills the top with name, badges, level, ID and country over it; followers · following · friends; Follow; Message.
- Hosts and room admins get **Invite** (in place of Profile): invite that viewer to join the live as a guest by **voice** (mic only) or **video** (camera + mic). The viewer gets "Join the live?" and only joins if they tap Join; invites last 2 minutes. Everyone else still sees Profile, and tapping the photo opens the full profile.
- ⋯ opens Mute (10 min) · Kick (1 hour) · Block · Report for hosts and room admins; viewers see Report only.
- Database: `seat_invites`, `room_seats.video`, RPCs `invite_to_seat` and `respond_seat_invite` (migration `20261119010000_seat_invites.sql`), with must-pass tests.

## 0.21.2 — New reseller slip (design B · Blue glass ticket)

- The reseller's confirmation slip is now a blue glass ticket (picked 18 Nov, without the diamond picture): buyer on top, big amount with a green Delivered tag, ticket notches, date · reference · reseller, and a barcode of the reference. Still built only from the server's record of the transfer.
- Fix: Wallet's "not on sale in your country" note no longer fails type checks when the dev server's stricter types are on.

## 0.21.1 — Reseller slip shows the right transfer

- Fix: right after a reseller sent diamonds, the slip could open with an older transfer (the list was still reloading). It now waits for the new transfer and shows that one.
- Fix: the amount on the slip was cut off at the top; the diamond sign is now a proper diamond icon.

## 0.21.0 — Phone number check before every withdrawal (design A)

- Earnings → Transfer: if the host has no verified phone number, they are sent to Account → Phone number first. Otherwise a sheet ("Confirm with your phone", `src/components/WithdrawPhoneSheet.tsx`) sends a 6-digit SMS code to that number (a Clerk first-factor check of the session), with resend after 45 s; the right code runs the withdrawal ("Confirm & withdraw Rs …").
- Server: trigger `withdrawals_require_recent_code` (migration `20261114030000_withdrawal_phone_check.sql`, applied live by the owner 14 Nov; checked) refuses a user-requested withdrawal unless Clerk's `fva` claim shows a code check in the last 10 minutes (`phone_check_required`). Tokens without `fva` and server-side payouts pass. Must-pass tests added.
- Needs SMS (phone numbers) switched on in the Clerk dashboard.

## 0.20.13 — Pakistan diamonds at Rs 2.5 each

- Owner, 14 Nov: 1,000 diamonds = Rs 2,500. Pakistan packs are now 100 = Rs 250, 400 = Rs 1,000, 1,000 = Rs 2,500, 2,000 = Rs 5,000, 10,000 = Rs 25,000 (migration `20261114020000_pk_prices_2_5.sql`, applied live). The old 140 / 350 / 700 / 7,000 packs are switched off and named "(retired)", not deleted (past payments point at them). Other countries are unchanged; withdrawal rates are unchanged.
- Google Play / App Store: products `zynalive_diamonds_100`, `_400`, `_1000`, `_10000` must be created in the store consoles before store billing can sell them.

## 0.20.12 — Live button on profiles (design A)

- Other people's profiles: while they are live, a red LIVE pill (`src/components/LivePill.tsx`) sits where Visitors is on your own profile — three sound bars rise and fall in turn and a soft light sweeps across every 2 s (still when the phone's Reduce Motion is on). Tapping it opens their live.

## 0.20.11 — Visitors only on your own profile

- Profile: the Visitors pill shows only on your own profile; nobody sees it on other people's profiles (owner, 14 Nov).

## 0.20.10 — Fix: Visitors button on your profile

- The name, level badges and Visitors pill were inside the photo's own button, so on phones the photo could take the tap and Visitors did nothing. They now sit in a layer over the photo, outside its button (`pointerEvents="box-none"` lets other taps through to the photo).

## 0.20.9 — Full PK Setting page

- PK Setting now lists every row of the owner's reference: 1v1 PK / Multi PK / Team PK tabs; PK mode (Single Round PK; Best of three PK — Soon); Time (3 / 5 / 10 mins ›); Enable prediction mode (Soon); Will PK be opened directly after the connection (works: `pk_settings.auto_open` — an invite to you starts the battle at once, in `invite_pk_battle`); Random PK gender preference (Soon: the app stores no gender); Random PK region preference (Any / your country ›); Auto Match (Soon); Allow to be recommended to other hosts.
- `pk_settings` gains `auto_open`, `pk_mode`, `prediction`, `gender_pref`, `auto_match`; `set_pk_settings` takes `p_auto_open`. Must-pass tests for open-directly. (Migration `20261114010000_pk_settings.sql` applied live by the owner, 14 Nov; checked.)

## 0.20.8 — PK records and PK Setting

- PK sheet (look B): the clock opens **PK records** (1v1 PK / Team PK tabs; each battle shows the date, WIN / LOSE / DRAW, and both hosts side by side with photo, host level and the diamonds they got); the gear opens **PK Setting** (1v1 PK): Time 3 / 5 / 10 min, Random PK region Any / my country, Allow to be recommended to other hosts.
- New table `pk_settings` (migration `20261114010000_pk_settings.sql`, RLS: readable by signed-in users, written only by `set_pk_settings()`); `respond_pk_battle` uses the challenger's chosen time. Hosts who turn off recommendations stay out of other hosts' suggestions and Random PK. Must-pass tests added.
- Not built (no server support): Best of three, prediction mode, open PK directly after connecting, gender preference (the app stores no gender), Auto Match.

## 0.20.7 — PK sheet laid out like the owner's reference

- Host live → PK (`PkInviteSheet`), owner 14 Nov ("same to same", in Zynalive's own glass look, no copied art): header with PK history (your ended battles: opponent, Won / Lost / Draw, score), How PK works, and close; mode cards 1v1 PK (works), Team PK and Multi PK (marked Soon: no server support yet); Random PK → Start (invites a random live host); Friends (you follow each other) and Agency (hosts in your agency) tabs with search; then Suggestions. Each row: photo with a live mark, host and wealth level, viewers, Invite.

## 0.20.6 — PK page A

- Host live → PK opens the new PK sheet (design A, `src/components/PkInviteSheet.tsx`): "Invite a host who is live now. N minutes, gifts decide" (N from `platform_settings.pk_battle`), a search box, Following / All live tabs (Following first when someone you follow is live), and each live host with photo, host level, title, viewers and Invite. Up to 60 live hosts are listed.

## 0.20.5 — Live chat size

- Live and party chat: the message list takes the left 72% of the screen and about 30% of its height (200–320 pt), so the video and the right-side buttons stay clear. Host live keeps its own 240 pt.

## 0.20.4 — Me: no frame button or tick

- Me: the sparkle (profile frame) button on the photo and the blue tick after the name are removed. Frames stay in Item bag; the tick still shows on social profiles.

## 0.20.3 — Camera Go live button

- Tab bar: the round middle button shows a camera (videocam) instead of +; it still opens Go live.

## 0.20.2 — Me: profile icon opens your social profile

- Me: the person icon at the top right now opens your social profile (user/[id]) instead of Edit profile; editing stays on that page's pencil.

## 0.20.1 — Visitors button A

- Profile: Visitors is a frosted glass pill (eye, number, "Visitors"; an arrow on your own profile, where it opens the list), design A of "Visitors button · 3 options".

## 0.20.0 — Liquid Glass look

- The Zynalive look (the `aurora` preset) is now **Liquid Glass** (owner, 13 Nov, Figma "Liquid Glass · Components"): near-black #07090C with soft blue and teal glows, frosted see-through cards (7% white, bright hairline rim, top sheen, soft shadow), glowing blue gradient buttons (white text), gold coins, red LIVE. No purple or pink.
- `GlassSheen` and `GlassBlur` are back on (real backdrop blur on iOS and web; Android keeps the frosted tint). Sheets are frosted glass; sheets over live video stay solid.
- The tab bar is a floating frosted pill above the bottom edge (`useTabBarStyle`, `TabBarGlass`); `useTabBarSpace` grows to match.

## 0.19.3 — Profile: Visitors next to the level badges

- Profile: the Edit profile and Share buttons under the stats are removed (edit and share stay as the icons at the top); Visitors now sits on the right of the Wealth/Host level badge line over the photo.

## 0.19.2 — Update reminder

- Old app versions keep working; when a newer build exists they show a blue bar at the top, "A new version of Zynalive is ready · Update" (opens the download), with ✕ to hide it until the next launch.
- The APK workflow writes its build number into the app (`EXPO_PUBLIC_APP_BUILD`); the newest build is `platform_settings.app_release.latest_build` (migration `20261113080000_app_release.sql`, applied live, starts at 16). APKs built before build 16 have no number and never show it.

## 0.19.1 — Social profile B

- Profile (user/[id]), design B (13 Nov): the photo fills the top half; name, ID, country and joined date over it with Wealth and Host level badges (`levels_of`) and the ID-check tick; "LIVE · N watching" tag opens the live.
- Stats card (Fans, Following, beans, Sent) under the photo, then bio, agency and visitors. Fan Club, top gifters (Contributions), Videos / Lives / About stay below.
- Follow, Chat and Gift (when live) on a bar at the bottom.

## 0.19.0 — All pages batch 1: Home A, Party B, Go live B, Messages C, Wallet A

- Home (A): "zynalive" title with search and bell; Popular · Following · Nearby · New · Party tabs with a blue underline (Party opens the Party tab); the category chips are gone; event banner and 2-column grid stay.
- Party (B): one wide card per room — Audio / Multi / Live tag, "N in room", title, the host and seated guests' faces (from `room_seats`), empty seats as grey dots.
- Go live (B): cover, title and close in one bar on top; round Live · Audio · Multi buttons; a solid Go live button.
- Messages (C): All · Unread · Fans · Following chips; Notifications (latest line and unread count), Zynalive Team (opens Help) and Gifts received pinned on top; chats as a plain list. My fans stays at /fans.
- Wallet (A): blue balance card, 3-column pack grid, Card / JazzCash / Easypaisa chips (JazzCash and Easypaisa open the official resellers), "Pay Rs …" button. Prices unchanged.

## 0.18.2 — System notice and room lines in live chat

- Every live chat (solo, audio and multi-live) starts with a **System notice**: minors are prohibited, the review team watches live content 24/7, report violations (owner, 13 Nov; Zynalive's own wording).
- The server now writes room lines into chat: **"<name> joined"** (once per person per room every 5 minutes), **"<name> has been muted by <name>"** and **"<name> has been kicked by <name>"** (amber). Triggers on `viewers` and `room_bans` → `messages.kind = 'system'`; clients still cannot write chat rows. Migration `20261113070000_room_system_messages.sql`; must-pass tests added.

## 0.18.1 — Hosts write their own room notice

- Audio live: the host taps the room notice line to write their own (up to 80 characters, word filter applied); everyone in the room sees it, and the default line shows when it is empty. `rooms.notice` + `set_room_notice()` (`20261113060000_room_notice.sql`): only the room's host, no direct writes. Must-pass tests added.

## 0.18.0 — Audio live A, Multi-live B

- Owner's picks (Figma "Audio live + Multi-live · 3 options each", 13 Nov):
  - **Audio live · A (Spotlight grid):** a room notice line ("be kind, no spam, no hate"), the host in a big seat (84) with a gold ring, 8 seats in two rows of four; empty seats are dashed with a "+" and their seat number. The host can still switch to Round table.
  - **Multi-live · B (3 × 3 grid):** the host's video takes the big 2 × 2 corner; guests fill the right column, then the row below, then further rows (the stage scrolls). Tiles have small square corners.

## 0.17.6 — Record button top right

- Earnings: the Withdraw / Records tabs are gone (owner, 13 Nov). A **Record** button sits at the top right of the header and opens a new **Withdrawal records** page (`/withdrawal-records`): every withdrawal with amount, beans, date and status. `Withdrawal` and `statusLabel` moved to `src/lib/withdrawals.ts` (with a test).

## 0.17.5 — Earnings: Withdraw page (design C)

- Earnings is now the owner's pick **C** (Figma "Earnings · Withdraw · 3 options", 13 Nov): **Withdraw / Records** tabs. Withdraw shows the rupees you can take out now (beans ready × your rate), beans ready / on hold / in review, a green bar to the minimum, the beans box with **All** and "You get Rs …", your **saved payment method** (the account of your last withdrawal, masked like 0300 •••• 567; tap to change), the **Withdrawal rules** from `platform_settings.withdrawal` (exchange rate per 10,000 beans, minimum, fee, hold days), a scam-prevention notice and a green **Transfer** button. Records lists past withdrawals with their status. Same server checks as before (verification, minimum, hold, `request_withdrawal`).

## 0.17.4 — Live history hidden

- Creator Center: the **Live history** row is hidden (owner, 13 Nov). The page `/host/history` still exists.

## 0.17.3 — Your agency from the Agency button, whatever your account role

- Me → **Agency** and the Agency hub now open **your agency** when you belong to one (owner, admin, manager or agent), not only for AGENCY_* account roles. The platform owner (OWNER_ADMIN) who runs "Zynalive Official" (code 1162) now lands on that agency instead of "Create an agency". New `useAgencyMember()` (reads your own `agency_members` row, allowed by RLS).

## 0.17.2 — Smaller, less zoomed look

- All app text is drawn 12% smaller (`UI_SCALE` 0.88 in `theme.ts`, applied in the shared `Text`) — the owner found the app "very zoomed" (13 Nov). Phone text-size settings still apply on top. Me: photo 104 → 88, the four button icons 42 → 36.

## 0.17.1 — Level button without numbers

- Me: the **Level** button no longer shows "Lv.1 · Lv.1" under it (owner, 13 Nov); Me no longer loads levels for it.

## 0.17.0 — Referral (invite friends)

- **Referral page** (owner's pick **A**, Figma "Referral page · 3 options", 13 Nov), from the Me **Referral** button: blue "Invite friends to Zynalive" banner, your invite link (`zynalive.com/i/<your ID>`) with **Copy**, **Share to WhatsApp**, more ways to share, "How it works", a box to type a friend's ID in your first 7 days, and **Friends who joined** (joined / went live).
- Invite links open `/i/<ID>` (works signed out): the ID is remembered and credited to the inviter right after sign-up/sign-in.
- Database `20261113050000_referrals.sql` (applied live): `referrals` (RLS: you see only your own rows; no client writes), `claim_referral(code)` (once, within 7 days of signing up, never your own code), `my_referrals()`. Must-pass tests added. **No rewards** — those need the owner's numbers.

## 0.16.7 — Me: four buttons

- Under Friends · Following · Followers, Me now has four buttons (owner, 13 Nov): **Level** (shows Lv.wealth · Lv.host, opens Level with the Wealth Level / Host Level tabs), **VIP**, **Agency** (same routing as the old Agency row: portal for agency staff, Agency hub for others) and **Referral**. The Wealth/Host level cards, the separate Level button and the VIP and Agency rows are removed (no duplicates). The Referral page waits for the owner's pick of three Figma designs; until then the button says it is coming soon.

## 0.16.6 — Level button

- Me has a **Level** button (owner, 13 Nov) above the Wealth level and Host level cards, showing both level badges. It opens **Level**: the owner's level page design with **Wealth Level / Host Level** tabs in the header (diamond page and mic page, same layout, curved track, privileges). The two cards open Level on their own tab. `/level/wealth` and `/level/host` still open a single page.

## 0.16.5 — Cleaner diamond

- Wealth diamond: far fewer facets (crown 4+2 top, 12 bezel, 8 pavilion) and no lines between facets (owner, 13 Nov: "remove many lines"); only the girdle shine line stays. Figma kit and app match.

## 0.16.4 — Rich glossy diamond

- Wealth diamond now looks like the owner's jewel reference (13 Nov), without the star on top: solid, saturated facets shaded darker within their own colour, softer facet edges, glossy white reflections on the crown and pavilion, still 2–3 colours per stone (no purple). Figma kit and app match.

## 0.16.3 — One diamond, 2–3 colours

- Each Wealth diamond now shows 2–3 clearly different colours flowing across the one stone (owner, 13 Nov): Bronze copper → gold → teal, Silver silver → sky → green, Gold orange → gold → green, Crystal cyan → green → gold, Sapphire blue → teal → gold. Less white wash so the colours show; no pink or purple in the blends. Figma kit and app match.

## 0.16.2 — Front-view diamond, bigger

- Wealth emblem follows the owner's reference photo (13 Nov), drawn by us (not the photo): a front-view brilliant diamond — wide flat top, crown and bezel facets, deep pavilion to a point — in 2–3 colours flowing across the stone per level group, with light and dark facets, white edges and sparkles. Larger on the level pages (200 px). Figma kit `Level/Emblem` (Wealth) and `scripts/make-level-emblems.mjs` share the same drawing.

## 0.16.1 — Glass diamond

- Wealth emblem is now a **glassy brilliant-cut diamond** in 2–3 colours per level group (owner, 13 Nov): crown and two-ring pavilion facets, see-through with white edges, bright table, reflections, sparkles, glow and shadow. Same art in the Figma kit (`Level/Emblem`, Wealth variants) and the app (`scripts/make-level-emblems.mjs`, `GEM` colours). Host mic unchanged.

## 0.16.0 — Real level badges, realistic emblems

- **Level badges are real** (owner, 13 Nov): in live-room chat every viewer's name has their **Wealth level** badge and the host's has their **Host level** badge (coloured by level group). New `public.levels_of(users)` (signed-in only, at most 100 people, levels only — amounts stay private) and `private.level_number`; migration `20261113040000_level_badges.sql` (applied live) also drops "Coming soon" from the two badge privileges. `LevelBadge` + `useLevelsOf` (batched, cached 5 min). Tests added.
- **Realistic 3D emblems**: the gem and mic now have light, shine, sparkles, a glow and a soft shadow, multi-colour per level group. Same art in the Figma kit (`Level/Emblem`, imported from the SVG) and in the app (`scripts/make-level-emblems.mjs`).
- Figma level pages show the owner's real account (Shahriyar Khan, ID 98317171, Wealth Lv.1 0/50, Host Lv.1 0/100).

## 0.15.8 — Multi-colour level emblems

- Level pages: the emblem is a **multi-colour** faceted gem (Wealth) or mic (Host), one colour set per level group, no box (owner, 13 Nov). Designed as the Figma kit component **Level/Emblem** (Kind × Group); the app images are rendered from the same colours by `scripts/make-level-emblems.mjs` into `assets/levels/`. Locked groups show the emblem faded with a lock.

## 0.15.7 — Level emblem without the box

- Level pages: the emblem is now just the level icon (diamond for Wealth, mic for Host), larger, in the level group's colour; the diamond-shaped boxes around it are gone (owner, 13 Nov).

## 0.15.6 — Level pages: the owner's liked design with a curved track

- Back to the design the owner liked (Figma "Level pages · owner reference layout"): flat diamond emblem per group with the level icon, gold **Get VIP** / **Go live**, "Wealth points 520 / 779", "Bronze · Lv.1–Lv.9 / Unlocked", privilege cards with VIP / Lv tags. The level-group track is now a **gentle curve** with all five groups on it (owner: no straight line). The faceted PNG emblems from 0.15.5 are removed. Privileges still come from `platform_settings.level_privileges`.

## 0.15.5 — Level pages same as the owner's reference

- Wealth Level / Host Level now match the owner's reference screen (13 Nov) in Zynalive's own art: "Purchase VIP" cream pill (Host: "Go live"), points as "Wealth Points 520/779", a big **faceted gem** (Wealth) or **crystal crest** (Host) per level group (new PNGs from `scripts/make-level-emblems.mjs`), arrows, a **curved track** with the shown group in the middle and its neighbours lower at the sides, **Unlocked/Locked**, then **My Privileges(n)** with **More ›** and privilege cards with an emblem pill.
- **Privileges are the owner's to add**: they come from `platform_settings.level_privileges` (`20261113030000_level_privileges.sql`, applied live) — each item has `from` (level), `title`, `body`, `badge` (`vip`/`level`), optional `href` and `soon`. Change them with `set_platform_setting`; no app update needed.

## 0.15.4 — Level cards on Me; Wealth Level and Host Level pages like the owner's reference

- **Me:** the four small cards are now two **level cards**, Wealth level and Host level (Lv.N, progress bar, diamonds to the next level); each opens its page. VIP moved to the first row of the Wallet group.
- **Wealth Level / Host Level pages** follow the owner's reference screen (13 Nov) in Zynalive's own art (Figma "Level pages · owner reference layout"): title with a **?** (how points work and every level's target), you (photo, level badge, points X / next, progress, **Get VIP** or **Go live**), a flat **level emblem** per group with arrows (Bronze 1–9, Silver 10–19, Gold 20–29, Crystal 30–39, Sapphire 40–50), the group track, **Unlocked / Locked**, and the group's **privileges** (VIP and Creator Center work today; the Wealth and Host badges in live rooms are marked "Coming soon").
- Level kit in Figma gained **Level card** and **Me level card**.

## 0.15.3 — Wealth level page and Host level page

- Level is now **two pages of their own**, `/level/wealth` and `/level/host` (owner, 13 Nov; Figma "Wealth level page + Host level page", built from the new **Level kit** on the Components page: Header tabs, Banner, Group header, Ladder row). The header tabs switch between the two pages. Each page: banner, progress (diamonds spent / received), level groups with the top-to-bottom ladder, and a "How to grow" card. Me's Level and Wealth cards open the Wealth level page; the Host card opens the Host level page.

## 0.15.2 — Level: Wealth level / Host level tabs in the header

- The Level header now holds two tabs, **Wealth level** and **Host level** (owner, 13 Nov), with a coloured underline on the open one; the page shows that one section. The Wealth and Host cards on Me open their own tab.

## 0.15.1 — Level page: owner's D + F design

- Owner picked **D + F merged** (Figma "Level page · D+F merged", 13 Nov). Each section (Wealth level, Host level) is a card: a solid colour banner with the icon, title, **Lv.N** and how many diamonds to the next level; a progress bar with your diamonds and the next target; then groups **Level 1–10 … 41–50**. The group with your level opens by default (tap any group to open or close it) and shows a ladder **from the first level at the top down to the last**: reached levels filled in, yours highlighted "You are here", the rest with the diamonds they need.

## 0.15.0 — Level page: Wealth level and Host level sections

- Level (from the owner's level-explanation reference, in Zynalive's own look) is one page with two sections, **Wealth level** and **Host level**. Each shows your level, a progress bar, how much you have and how much more to the next level, then every level's target in groups (**Level 1–10, 11–20 … 41–50**) as tiles; your level is outlined and levels you reached are filled. Replaces the separate Wealth/Host pages; the Me cards open Level.
- **Host level now counts diamonds received** in gifts (owner, 13 Nov), not beans. Targets are still the proposed curve (waiting for the owner).
- Database: `20261113020000_level_targets.sql` (applied live): `level_on_curve` also returns every level's target; `my_levels()` host = diamonds received. Tests added.

## 0.14.9 — Wealth level and Host level pages

- The Level page now holds two pages: **Wealth level** and **Host level**. Level shows both as cards (Lv.N, progress bar); tapping one opens its own full page (`/level/wealth`, `/level/host`). The Wealth and Host cards on Me open those pages directly. Replaces the two tabs from 0.14.8.

## 0.14.8 — Level page

- Me: the ID card is now **Level**. It opens a Level page with two tabs, **Lv.N Wealth** and **Lv.N Host**, each showing the level, a progress bar and how much more is needed for the next one. The Wealth and Host cards open the same page on their tab (the pop-up sheet is gone). Your ID still shows under your name.

## 0.14.7 — ID, Wealth and Host levels on Me

- Me cards are now **ID · Wealth · Host · VIP**. Wealth level grows with diamonds you spend on gifts; Host level grows with beans you receive. Each card shows Lv.N and a progress bar; tapping opens how many more you need to reach the next level.
- Targets (proposed, waiting for the owner's approval): level L needs base × (L−1)^2.5, 50 levels. Wealth base 50 diamonds (Lv2 50, Lv3 283, Lv10 ≈12,150, Lv50 ≈840k); Host base 100 beans (double). Stored in `platform_settings.levels`, changeable without an app update.
- Database: migration `20261113010000_levels.sql` (applied live) — `private.level_on_curve`, `public.my_levels()` (signed-in users only, reads only your own gifts), index `gifts_sender_idx`. Must-pass tests added.

## 0.14.6 — Me page like the owner's reference

- Me follows the layout the owner sent (13 Nov), in Zynalive's own colours and icons: Settings and Edit profile icons at the top right; a big centred photo (gold ring, frame button), name, badges and ID; Friends · Following · Followers in large numbers; four shortcut cards (Wallet with your diamonds, VIP, Agency, Earn money → Creator Center); then plain rows with round colour icons, groups split by a darker band (Creator Center · Event Center / Wallet · Earnings · Reseller center · Item bag / Task center · Fans group · Rankings / Help). Same rows and who-sees-what rules as before; Settings moved to the top-right icon. No purple or pink.

## 0.14.5 — Me page remake (B)

- Owner picked **B · Profile card + sections** (Figma "Me page remake · 3 options", 12 Nov). Me is now a profile card (photo with the frame button, name, badges, ID, **Edit**, and Friends · Followers · Following centred under it), then four titled boxes: **Hosting** (Creator Center, Agency, Event Center), **Money** (Wallet, Earnings, Reseller center, VIP), **More** (Task center, Fans group, Item bag, Rankings, videos) and **Help** (Help & support, feedback, Settings). Same rows and the same who-sees-what rules; only the grouping and look changed.

## 0.14.4 — No zoom

- Owner: remove zoom in and zoom out. On the web, the app and the website pages (home, download, pay, recharge and the rest) no longer zoom: pinch, double-tap and the iPhone auto-zoom when typing in a field are off (`maximum-scale=1, user-scalable=no`, `touch-action: pan-x pan-y`, and iPhone Safari's pinch gesture cancelled, since it ignores the viewport setting). Ctrl+scroll zoom is off inside the app on computers. Scrolling is unchanged. `scripts/web-landing.mjs` patches `app.html` at build time and fails the build if it can't. The Android app never zoomed.

## 0.14.3 — Me: simple list (A)

- Owner picked **A · One list, small icons** (Figma "Me · simple list · 3 options", 8 Nov). Me now has a small header (56 px photo with the frame button, name and badges, ID, **Edit**), one line of counts (Friends · Followers · Following, tap to open), then one plain list: small blue icon, name, value, arrow, a thin line under each row, no boxes or icon tiles. **Settings** is the last row (the top Edit/Settings buttons are gone). Same items and the same who-sees-what rules as before.

## 0.14.2 — No bubbles

- Owner: remove bubbles from the whole app.
  - **Chat bubbles:** live chat shows plain lines (name above, message with a soft shadow so it reads over video); direct messages are plain text, yours on the right in blue.
  - **Floating hearts** in live rooms are off (likes still count).
  - **Decorative circles:** the VIP page's glow and the circle on the tier card, and the ripple rings around a talking party host, are gone (the talking ring stays).
  - **Round pill badges:** every `borderRadius: 999` pill (chips, tags, badges) and the viewer-count pills are now square-cornered (6); `radius.pill` is 8, so buttons, chips and tab switches are rounded rectangles.

## 0.14.1 — Owner command center row hidden

- Me: the "Owner command center" row is hidden. The console itself is unchanged and still opens at **admin.zynalive.com** (or `/admin`) and from AI briefing notifications.

## 0.14.0 — Classic dark look

- Owner picked **B · Classic dark** (Figma "Classic look · 3 options", 8 Nov). Zynalive's palette (`src/lib/theme.ts`, preset id still "aurora") is now flat charcoal: background `#121417`, solid cards `#1C1F24` with `#2A2E35` lines, white text, one blue accent `#2F7FE4` with white button text. No gradients, glow, purple or pink. Live rooms use the same palette.
- The tab bar is a classic full-width bar along the bottom edge (was a floating pill).
- Every hard-coded purple or pink in screens (games, beauty, gifts, agency, launch screen, profile ring, etc.) is swapped for blues and teals; Diamond VIP is now platinum grey. The website (`site/site.css`) matches: charcoal, blue buttons, no purple-pink gradient.
- Other brands' presets (Glass & sky, Midnight) are unchanged.

## 0.13.92 — Auto bug check fix

- Host live: the "clear a leftover pause" call on opening the screen now runs only when the room is live; before, it was sent before the room went live and the server refused it (`set_live_paused` → `not_live`, twice on 7 Nov). Harmless to users, but noise in the logs.

## 0.13.91 — The new logo everywhere

- New `LogoMark` (assets/logo.png). The computer sidebar and the Terms/Privacy pages show the logo next to the name (`<Wordmark logo />`); the reseller confirmation slip shows it at the top, and the slip card is now the logo's teal-to-blue (it was blue-purple-pink). The website's Pay and Recharge pages use the real logo instead of an old drawn "Z".

## 0.13.90 — New logo colours (teal → blue)

- Owner picked **B · Teal → blue** (no purple or pink). The Ring Z logo is redrawn on a teal-to-blue tile everywhere: app icon, Android adaptive icon (background, foreground, monochrome), splash, in-app logo, website logo and favicon, and the share image (`og-image.png`, which still showed the old cat).
- All of them are rendered from one definition: `node scripts/make-logo.mjs` (master copy in `assets/logo-mark.svg`). The unused purple `logo-animated.svg` is removed. Phones show the new icon after the next APK build.

## 0.13.89 — Owner picks A · A · A

- **Verification page — A · Timeline** (Figma "Verification pages · 3 options"): a title for each state (Become a verified host / We are checking your ID / You are verified / Not approved this time), a 3-step timeline with ticks (the declined step shows the reason in red), "Have these ready" and tips while you still need to submit, and the action at the bottom (Start verification · Refresh status · Open Creator Center · Try again + Contact support).
- **Creator Center — A · Simple lists**: the dashboard gets a menu card (**Earnings**, **Live history**) in place of the Recent lives list. New **Live history** page (`/host/history`): This week / Last week / This month, total live time and gifts, every live with its length, peak viewers and gifts (tap for the summary). Shared helpers in `src/lib/liveHistory.ts` (+ tests). The Earnings page already matches A and is unchanged.
- **Public APK download — A · public GitHub repo**: the "Android APK" workflow also publishes `zynalive.apk` as the latest release of the public repo `Shahriyarkhan84-gif/zynalive-download` (only when the `DOWNLOAD_REPO_TOKEN` secret is set). zynalive.com/download reads that release for the button link, size and date, and falls back to `/download/android` until it exists. It no longer asks Supabase storage for `latest.json`.

## 0.13.88 — Host live: viewers list

- Owner picked **A · Bottom sheet list** (Figma "Host live · viewers list · 3 options", 7 Nov). In the host live room the 👁 viewer count is now a button: it opens **Viewers** with two tabs, **Watching now · N** (who is in the room right now, from LiveKit) and **Top gifters** (this live, from `host_live_stats`). Rows show photo, name, ID and diamonds sent this live; tap anyone for their profile card (follow, mute, kick, make admin). Works in PK battles too.
- New `ViewersSheet` component; `ViewerIds` (in HostControls, loaded through LiveLazy) reports who is in the LiveKit room.

## 0.13.87 — Profile badges hidden

- Me: the "Not verified" / "Verification pending" / "Verification declined" badge under your name is hidden (verification now lives in Creator Center).
- Social profile: the **Host** chip is hidden; the agency chip and Visitors stay. The blue verified tick next to the name is unchanged.

## 0.13.86 — VIP pages: option A (Tier tabs)

- Owner picked **A · Tier tabs** (Figma "VIP pages · 3 options", 7 Nov). The VIP page keeps its tier tabs and coloured tier card, now with the monthly price on the card when on sale.
- **Tap any privilege** to open a sheet: what it does, and which tiers include it (tap a tier to switch to it).
- **My VIP** for members: plan, status, price and next payment, a **Change plan** button and "Cancel any time … you keep VIP until <date>". The bottom button reads **Manage or cancel** (Stripe's billing portal), also in the terms.

## 0.13.85 — Verification first, then Creator Center

- Owner's rule: everyone completes host verification before using Creator Center. Me has one **Creator Center** row: approved hosts open the dashboard; everyone else (not verified, in review, declined, or not a host yet) opens the verification steps ("Verify first" / "Become a host"). The separate "Verification for hosting" row is gone.
- `/host/dashboard` (also creator.zynalive.com and the Go Live "Center" button) sends anyone not approved to `/hosting`. Once approved, the verification page's button is **Open Creator Center**. Titles: "Creator Center" and "Creator Center · Verification".

## 0.13.84 — SVIP renamed VIP

- The monthly membership formerly called **SVIP** is now **VIP** everywhere: Me row, page title, tiers **VIP · Super VIP · Diamond VIP**, admin prices, terms, privacy and the `vip` Edge Function's messages. The old earned VIP levels stay removed (0.13.83). The route stays `/svip` so Stripe return links keep working.

## 0.13.83 — VIP levels removed; SVIP stays

- The earned **VIP levels** page (V1…, by diamonds bought) is removed, with its Me row, the shortcut on the SVIP page, and the level chips on profiles and in Visitors (`src/app/vip.tsx`, `src/lib/svip.ts` and its test deleted).
- **SVIP** (the monthly membership: SVIP · Super SVIP · Diamond SVIP) stays as it was, under one Me row "SVIP".

## 0.13.82 — Agency hub: Join an agency hidden

- The "Join an agency · Hosts" card is hidden from the agency hub; only "Create an agency" shows (and "Open my agency" for agency staff). The join screen itself is unchanged.

## 0.13.81 — Glass look removed (Outline)

- Owner picked **C · Outline** (Figma "Remove glass · 3 options", 6 Nov). App-wide: no see-through cards, no sheen, no backdrop blur and no card shadows. Cards, chips, tabs and buttons have no fill and a thin solid line (`#2A3550`); the screen background is plain night (`#070B14`) with no cyan/violet glows. Sheets and the tab dock are solid with the same outline. Live video rooms keep their colours.
- Done in one place: the Aurora palette (`src/lib/theme.ts`) and `GlassSheen`/`GlassBlur`/`glassShadow`/`Sheet` in `ui.tsx`, plus the tab dock in `Menus.tsx`.

## 0.13.80 — Host stats bar without Viewers

- Host live room: the stats bar under the top row now shows **Beans · New fans · Live time**; the Viewers cell is removed (the 👁 viewer count in the top row stays).

## 0.13.79 — Live control removed (owner's choice)

- The host's Live control panel (0.13.78) is removed from the app; the host and viewer live rooms are back to how they were before it (no swipe panel, goal bar or pinned message). The server functions and room columns from `20261106010000_live_control.sql` stay in place, unused, so nothing on the server had to be undone.

## 0.13.78 — Host Live control panel

- Host live room: a **Live control** panel (Figma "Host features · C Control panel", picked 6 Nov) slides in when the host **swipes right from the left edge** (or taps the gradient tab there); swipe left or tap outside to close. Five tabs:
  - **Goal**: name it and pick ◆ 10K / 50K / 100K / 500K; counts gifts from when it starts; clear any time. Viewers (and the host) see a gold progress bar under the top bar, with "Goal reached!" when met.
  - **Pin**: one message (≤120, word-filtered) shown at the top of everyone's chat until unpinned.
  - **Stats**: viewers now, peak, new fans, gifts, beans earned, live time (refreshes every 5 s) and the top 3 gifters.
  - **Managers**: the room's admins with Remove, and add by 8-digit ID (followers only, up to 5 — the existing rule).
  - **Viewers**: Watching now (from the LiveKit room) and Contributions this live (top 50); tap anyone for their profile card.
- Server (`20261106010000_live_control.sql`, applied live): rooms get `pinned_message`, `goal_label`, `goal_target`, `goal_started_at`; host-only `set_room_pin`, `set_room_goal`, `host_live_stats`, `my_room_admins`, `set_room_admin_by_number`; signed-in `room_live_extras(room)` for the goal and pin. Must-pass tests added.

## 0.13.77 — Viewer live room: Clean view

- The viewer's live room uses design **C · Clean view** (Figma "Viewer live room · 3 options", picked 6 Nov): the right-hand button column is gone. The top bar is host · gradient **+ Follow** · 👁 viewers · close (top gifters stay in PK battles). One floating bar under the chat: **Say hi · ♥ Like · Games · More · Gift** (Share and Join are in More).
- **Tap the video** to hide or show all controls (a close button stays); a short hint shows when you arrive. **Swipe up** opens the next live (most-watched first, skipping ones you just saw); a small "⌃ Swipe up for the next live" sits at the bottom. `src/lib/liveGestures.ts` (+ tests); analytics `live_swiped_next`.

## 0.13.76 — Owner, agency owners and resellers can send to their own wallet

- Owner decision: a reseller (the owner included) can send diamonds from their reseller stock to their **own** ID, and an agency owner (the agency's admin) can send from the agency balance to their own ID. Agency managers still can't send to themselves. Each self-send is an ordinary "sent" entry (recipient = sender) plus a wallet credit, so it stays on the record. Migration `20261105100000_self_send.sql` (applied live); must-pass tests updated.
- Note: diamonds from stock the owner added for free become real wallet diamonds; gifts made with them turn into host beans that can be withdrawn.

## 0.13.75 — Visitors lives on your social profile

- Me: the **Visitors** button is removed (back to Friends · Followers · Following). Visitors is on your **social profile**: the cyan-to-violet **N Visitors** button under your name opens the list in a sheet there. The /visitors page still exists for links.

## 0.13.74 — Confirmation slip: Share card design

- The reseller confirmation slip now uses design **C · Share card** (picked from three options in Figma): a colourful card with the buyer's photo and a green ✓ seal, name and ID, "received ◆ amount", and a strip with Date · Reference · From reseller. **Share to WhatsApp** opens WhatsApp with the slip text filled in (falls back to the share sheet), then **Done**. Still built only from the server's transfer record.

## 0.13.73 — Reseller confirmation slip

- Reseller center: after every diamond transfer a **confirmation slip** opens (Figma "Reseller · confirmation slip"): Diamonds sent, Buyer ID, Buyer name, Diamonds, Date, **Reference no** (`ZL-R-…`, the server's transfer entry), Sent by (reseller name · ID), Status Delivered ✓, with **Share slip** (text for WhatsApp etc.) and Done. Every "Sent" row in History has a **Slip** button to open it again.
- The slip is built only from the server record, so it always matches a real transfer; it has no hand-typed amounts or prices (what the buyer paid isn't recorded). `src/components/TransferSlip.tsx`, `src/lib/slip.ts` (+ tests).

## 0.13.72 — Visitors button on your profile opens the list in place

- Your own profile: the "N visitors" chip is now a **Visitors** button (cyan-to-violet, footsteps icon, chevron). Tapping it opens your visitors right there in a sheet (totals, last 30 by day, VIP badge, time, follow +); tapping a person closes the sheet and opens their profile. Other people's profiles keep a plain "N visitors" chip. The list is one shared component (`src/components/VisitorsList.tsx`) used by the sheet and the Me → Visitors page.

## 0.13.71 — Visitors button + page (Figma)

- Designed in Figma ("Visitors · button + page", App 1 · Host & users) and built to match: on Me the **Visitors** number is the highlighted teal button, with a red **+N** badge for today's visitors; the Visitors page shows its totals on a glass card (today in teal) and a 🔒 "Only you can see who visited" note.

## 0.13.70 — Visitors page redesign

- **Visitors** now shows **Total visitors** and **Visitors today** at the top, then **Last 30 visitors** under day headings (Today, Yesterday, the date). Each row: photo, name, VIP level badge, the time of the visit, and a round **+** button to follow (✓ when you already follow; tap to unfollow). Tap a person to open their profile.
- Server (`20261105090000_visitors_page.sql`): `profile_views.last_at` keeps the time of each person's latest visit that day; `my_profile_visitors(p_limit)` now returns `{ total, today, visitors[] }` with each visitor's VIP progress. Still only your own visitors; blocked people and deleted accounts left out. Must-pass tests updated.

## 0.13.69 — Profile visits, read receipts and language are saved again

- Three "fire and forget" server calls never ran (Supabase only sends a request once it is awaited or `.then()`'d): **profile visits** were never recorded (so Visitors stayed at 0 for everyone), **opening a chat** never marked the messages as read (unread dots stayed), and **choosing a language** never saved it to your profile. All three now run. A new test (`lazySupabaseCalls.test.ts`) fails if a `void supabase.rpc/from(...)` without `.then(...)` comes back.

## 0.13.68 — Visitors button on Me

- Me: **Visitors** is now a fourth number next to Friends · Followers · Following (with your visitor count); tapping it opens the Visitors list. It replaces the Visitors row lower down.

## 0.13.67 — Visitors list

- New **Visitors** page (`/visitors`): who opened your profile, newest first, with how long ago ("Today", "Yesterday", "3 days ago") and how many days they visited. Only you can see your own list. Open it from Me → **Visitors**, or tap the "N visitors" chip on your own profile.
- Server: `public.my_profile_visitors(p_limit)` (migration `20261105080000_profile_visitors.sql`, security definer, signed-in only): returns only the caller's visitors; blocked people (either way) and deleted accounts are left out; `profile_views` stays closed to clients. Must-pass tests added.

## 0.13.66 — Interests removed

- **Interests** are gone: the chips in Edit profile, and the "What do you love watching?" step after sign-up (sign-up questions are now just the birthday, then straight into the app). Home's Discover no longer ranks lives by interests: AI recommendations first, then by viewers. The `interests` column stays on the server, unused.

## 0.13.65 — Profile photos removed

- Edit profile: the **Profile photos** section ("Up to 6. The first one is the big cover on your profile.") is gone. The profile cover is now always your profile picture (the profile page no longer looks up gallery photos). No one had uploaded any. The `profile_photos` table and its functions stay on the server, unused.

## 0.13.64 — Fan club above Contributions

- A host's social profile now shows **Fan club** as a one-line button directly above the **Contributions** button, in the same style (icon tile, "Fan club", member count, latest member photos). Followers tap **Join** right there; members see **Joined** (tap to leave, with a confirm); others see "Follow to join". It was a big card lower down, inside the profile tab under Basic information.

## 0.13.63 — Friends, Followers and Following on Me

- Me: the "View profile ›" link is gone (tapping your photo still opens your profile). In its place, three numbers: **Friends · Followers · Following**; each opens the new **Friends & followers** page (`/connections`) on that tab.
- Friends & followers: three tabs with counts; each person shows photo, name and ID (tap to open their profile) and a **Follow / Follow back / Following** button that updates at once. Friends = people you follow who follow you back (`src/lib/connections.ts`). Empty, loading, error and offline states included.

## 0.13.62 — "Confirm it's you" shows the code boxes

- The "Confirm it's you" sheet (setting a password, adding a phone, signing out a device…) stuck on "Sending you a code…": asking Clerk for the code changes the session, which threw away Clerk's answer. Fixed, with a test that reproduces it. The 6 code boxes now show at once ("enter the 6-digit code we sent to k••••8@gmail.com"), the code checks itself when the 6th digit is typed, a wrong code clears the boxes, and **Send a new code** sends another.

## 0.13.60 — "Loading module … failed" fixed for good

- The automatic reload from 0.13.57 could land on the old page again (the browser answered from its cache), fail a second time and show the raw "Something went wrong · Loading module …/live-<hash>.js failed". Now: the reload asks for the page with a fresh `_v=` marker (removed from the address bar on arrival), HTML pages are served `Cache-Control: no-cache`, and a missing `/_expo/static/` file answers 404 instead of the app page. If it still fails, a friendly **"A new version of Zynalive is ready · Reload"** screen replaces the error.

## 0.13.59 — Game Center in the live room

- The live room's **Game** button is now **Games** (Figma "Live room · Game Center", built from the glass kit: Rail button + new `Icon/live-games`). It shows a red "new" dot until this phone first opens it, then opens the **Game Center** sheet: your game points, the **X · Y · Z** card (live countdown, Play opens the game panel as before), two "Soon" tiles for future games, the free-points note and How to play. `src/components/GameCenterSheet.tsx`; analytics `game_center_opened`.

## 0.13.58 — Task center loads again

- Me → Task center showed an error for everyone: it counted today's gifts with `select('*')`, but signed-in users may read only some columns of `gifts` (column grants), so the server answered 403. It now counts by `id`. No other screen asks for `*` on the column-restricted tables (agencies, gifts, pinned_profiles, profiles).

## 0.13.57 — No more "Loading module … failed" after an update

- Website: a page left open while a new version went live showed "Something went wrong · Error: Loading module …/settings-<hash>.js failed" (the old page asked for a file the new version no longer has). The app now reloads itself once onto the new version instead (`src/components/AppErrorBoundary.tsx`, `src/lib/staleChunk.ts`); if that happens twice within a minute it shows the usual error screen with Retry, so it can never loop.
- Android APK build: `.github/apk-public.env` was missing the (public) Clerk publishable key, so a GitHub-built APK would have opened on "Configuration needed". Added.

## 0.13.56 — Settings tidy-up

- The page title showed twice ("Settings" in the bar and again on the page): the second is gone.
- Duplicates removed: the **Edit profile** row (the profile card's Edit button does it) and the **Delete account** button at the bottom (it lives in Account management now, with the rest of the account's sign-in and security).
- **Clean cache** moved out of About into its own **This device** section; Privacy policy gets its own icon (it shared the padlock with Privacy).

## 0.13.55 — Account management: design I (no profile block) + devices

- Settings → Account management redesigned to Figma **I · Centered profile**, without the profile block (picked 5 Nov): one list (Email, Phone number, Google & Apple, Password), then **Signed in on**: every device signed in to the account (this one first, with place and last use), each other one with **Sign out** (asks "Confirm it's you" when Clerk wants it), then Delete account. `src/lib/devices.ts` names devices ("Android phone", "Chrome on Windows").
- Password page: key icon, "Create a password / Change your password · For k••••8@gmail.com", the rule checklist in one line.

## 0.13.54 — Account management: Simple list design

- Settings → Account management uses design **D · Simple list** (Figma, picked 5 Nov): your photo, name, ID and staff role on top; rows with coloured icons grouped into **Sign in** (Email, Phone number) and **Security** (Google & Apple, Password); missing items show a teal **Add / Set / Connect**; Delete account sits apart at the bottom.
- Password page: one **Show passwords** toggle, a live checklist (at least 8 characters, letters and numbers, both match) and the Save button at the bottom. Passwords now need letters and numbers (`src/lib/passwordRules.ts`).
- `ListRow` gains optional `tint` (icon colour) and `valueColor`.

## 0.13.53 — Account management split into pages

- Settings → Account management is now a short list; each item opens its own page: **Email** (see it, or add one with a code; it becomes your sign-in email), **Phone number** (add with an SMS code), **Google & Apple** (connect), **Password** (set or change, typed twice), and **Delete account**. Every page has the "Confirm it's you" code step built in. Shared `useReverifySheet()` and `src/lib/mask.ts`.

## 0.13.52 — "Confirm it's you" for account changes

- Setting or changing your password, adding a phone and linking Google/Apple in Settings → Account management failed with Clerk's "You need to provide additional verification to perform this operation" when the sign-in wasn't recent. Now a **Confirm it's you** sheet sends a one-time code to the account's email (or phone); after the code the change goes through. Cancelling cancels the change. (`src/components/ReverifySheet.tsx`, Clerk `useReverification`.)

## 0.13.51 — Website redesign (A · Photo wall)

- zynalive.com takes the app's new dark look (Figma "Website homepage · A · Photo wall"): near-black background, dark glass cards, teal accent, rounded cyan → violet → pink buttons, dark header and footer, on every page (Home, Creators, Agencies, Safety, About, Download).
- Home hero: a tilted, slowly drifting wall of live cards (the same 8 made-up AI people as the loading page, served from `public/site/hosts/`, two with a teal "live now" outline) behind "Go live. Meet people. **Back your favourite hosts.**", with Open Zynalive and Get the Android app. Phones get the wall behind the text with a darker shade; reduced motion stops the drift.

## 0.13.50 — Go Live screen redesign (A · Clean glass)

- The screen before going live (Figma "Go Live screen · A · Clean glass"): the camera stays clear. On top, a slim glass bar with the cover (tap to add/edit; still required) and the title; category chips under it (selected one in the cyan-violet gradient); round glass tools down the right side (Flip, Cover, Creator Center); at the bottom the mode tabs (Multi-guest LIVE · LIVE · Audio LIVE) and a wide cyan → violet → pink **Go LIVE** button. Voice parties keep the Spotlight / Round table choice. Soft dark fades at the top and bottom keep text readable over the camera.

## 0.13.49 — Bug list fixes (5 Nov)

1. **Loading page never stuck:** after 12 s still loading (sign-in service unreachable, bad internet) it says so and shows **Try again** (reloads the website / restarts the app).
2. **Wrong account on a portal:** agency.zynalive.com and reseller.zynalive.com "not for you" pages now have **Sign out** (like the admin console), via the shared `PortalNoAccess`.
3. **Google/Apple staff on portals:** the portal sign-in explains that the page needs a password and the admin can set one (Reset password in the admin console).
4. **Old blue-tick function switched off:** nobody can call `set_profile_verified` any more and old hand-given ticks are cleared (`20261105070000_bug_fixes.sql`).
5. **Closing the X · Y · Z game:** a round close button (top left of the game) besides the handle.
6. **Zyna AI's unused stake** column removed.
7. **Game housekeeping:** finds unsettled rounds through a small index and cleans old rounds only after settling one, not on every 2-second refresh.
8. **Loading pictures** recompressed: 164 KB → 108 KB.
9. Out-of-date comments about the owner tick corrected.

## 0.13.48 — Admin resets staff passwords

- Admin console → Users → open a person → **Reset password** (staff accounts only: agency owners/members, active resellers, super admins; never the owner, never yourself; only the owner can reset a super admin). They're signed out everywhere and the admin sees a one-time 16-character temporary password to pass on privately; it's stored nowhere. The reset is in the audit log (without the password).
- New Edge Function `admin-reset-password` (uses `CLERK_SECRET_KEY`, server-only) and SQL `20261105060000_staff_password_reset.sql` (`internal_staff_password_reset`, service role only, decides who may reset whom and writes the audit line). Tests in `10_must_pass.sql` and `_shared/password_test.ts`.

## 0.13.47 — Sign-in-only pages for the staff portals

- On **admin.zynalive.com**, **agency.zynalive.com** and **reseller.zynalive.com** the signed-out page is a sign-in page titled for that portal (Admin console / Agency portal / Reseller center): email + password only, and "Forgot password? Contact the admin." as plain text (no self-service reset there; the reset page redirects to sign-in). No "Create an account", no Google/Apple buttons (they can create accounts), no welcome screen; the sign-up pages redirect to sign-in there. Staff get access from the owner. zynalive.com, creator.zynalive.com and the phone app keep sign-up as before.
- On admin.zynalive.com a signed-in account without admin access sees "No access" with a Sign out button (it used to bounce back to "/", which on that address leads to the console again). The agency portal and reseller center already show their own "not for you" pages.

## 0.13.46 — Owner tools off profiles

- Blue tick: **only** passing the ID check (Hosting verified) gives the blue tick, everywhere including Home's Featured cards (owner decision). The hand-given tick is gone: accounts that only had the owner's tick lose it until they pass the ID check, and the admin console no longer has a "Give blue tick" button (it shows whether the person has the tick).
- Wording: passing the ID check now reads **"Hosting verified"** everywhere (the badge next to the blue tick, the tick's screen-reader label, Create an agency's checklist, and the admin console), since the ID check and host verification are the same step.
- The "Owner tools" box is gone from people's profiles. Its controls (give/remove the blue tick, pin to / unpin from Home, and the Home cover of a pinned ID) moved to the admin console: Users → open a person → "Blue tick and Home". Same server checks (owner only).

## 0.13.45 — New loading page

- The loading page (shown while the app starts) is redesigned (Figma "Loading page · B + C"): soft live-card shapes drift slowly behind on near-black, a cyan-violet-pink ring spins anticlockwise around the logo, led by its bright tip, "zynalive" writes itself out, and a LIVE pill with a blinking red dot sits under it. Respects reduced motion (everything shows without moving).
- The drifting tiles are live-card photos (8 made-up people, AI pictures from our Figma file, bundled as ~20 KB JPEGs in `assets/launch/` so the page never waits on the network); two tiles have a teal "live now" outline.
- Fix: the name could be cut off ("zynaliv") if the brand font finished loading after it was measured.
- `Wordmark` takes optional `color` / `accent` so it reads on dark backgrounds in the light theme.

## 0.13.44 — Home live cards, new style

- Home's Featured cards (shown when nobody is live, and under the live grid) get the same look: the person's own photo fills the card (cover photo, else profile picture), no profile circle and no ID line, just the name (with the blue tick) at the bottom; Official/TEST badges stay so nobody mistakes them for a person; live people get the teal sound-bars mark.
- Home live cards are a bit squarer (1 : 1.1) with nothing covering the photo: a teal sound-bars mark top left (with "PK" or "Party" next to it when it applies), the viewer count top right as an outline person icon and number, a blue-violet "Top N" pill above the name for the top 4 lives, and the host's name in larger text at the bottom. The coloured LIVE / Party / PK labels and dark pills are gone.

## 0.13.43 — X · Y · Z mini game in the live room

- New **Game** button on the live room's right rail opens the X · Y · Z game (Figma "R3 · Floating glass"): three see-through seats over the stream, a countdown ring on the right, and a bar with your game points on the left, chips 100 / 1K / 10K / 100K and a History button. No title bar; tap the handle at the top to close. The chat moves up and the rail hides while it's open.
- One shared round every 40 s: 30 s to put points on X, Y or Z (one seat a round, tap again to add, up to 100,000), then the 9 cards turn over one by one in their own place, the hand name appears across each seat's cards, losing seats dim and the winner glows gold. Hands: Trail > Sequence > Pair > High card. A right pick pays 2.9x.
- History shows only the last 10 results as three rows (X, Y, Z) with the winning hand's letter (H, P, S, T).
- **Zyna AI** plays every round too: a robot badge marks its seat. Its picks follow the owner's pattern A C B B A A B B B B A B A B (A = X, B = Y, C = Z), repeating. It can't see the cards (same hidden deal as everyone) and its stake isn't added to the seat totals.
- **Game points only, never coins:** 50,000 to start and a free top-up to 50,000 once a day. Points can't be bought, sent, withdrawn or swapped for coins, diamonds or money.
- Database: `20261105050000_xyz_game.sql` (`xyz_rounds`, `xyz_bets`, `xyz_players`; `xyz_state()`, `xyz_bet()`). The server deals and fixes the winner when the round is created; the cards stay hidden until bets close. Tests: `98_xyz_game.sql` and must-pass cases.

## 0.13.42 — No profile-circle row on Home

- Home no longer shows the row of round profile pictures of who's live above the live cards; the grid of live cards starts right under the tabs.

## 0.13.41 — Live cards show only the name

- Home live cards: the bottom shows only the host's name (with role badges); the title, category and flag line is gone. The viewer count moves to a small pill at the top right (next to TOP rank when shown). The title and country are still read out by screen readers.

## 0.13.40 — Live cover separate from the profile

- The cover picked on Go Live now changes only the live card on Home. It no longer joins the profile gallery, and changing profile photos or the profile picture no longer changes the live cover (reverses 0.13.22, owner's decision). A brand-new room still starts with the profile picture so it isn't blank.
- Database: `20261105040000_separate_live_cover.sql` (drops the sync triggers; `set_room_cover` only sets `rooms.cover_url`). Tests updated.

## 0.13.39 — Admin console batch 2: catalogue, word filters, audit log

- **Packages:** diamond packages per region with price, per-100 price, store product id and on/off; add or edit (Figma "Admin console · batch 2").
- **Gifts:** the gift catalogue as cards with price, 30-day sends and region limits; add, edit, switch off.
- **Frames:** frames with colours, price, duration and current owners; add or edit.
- **Word filters:** add a word as Mask or Block, filter, remove.
- **Audit log:** every admin, AI and system action, searchable, filtered by people / AI / system, with older pages.
- Database: `20261105030000_admin_catalog.sql` (admins only; every change audited with before/after; items are switched off, never deleted). Must-pass tests added. Test fix: the agency-balance case frees its fixed code first (random codes from other tests could clash).

## 0.13.38 — Admin console at admin.zynalive.com (batch 1)

- The owner admin is now web-only at **admin.zynalive.com** (Figma "Admin console · admin.zynalive.com · batch 1"): a sidebar on wide screens, chips on phones; the phone app's Admin opens the web address.
- **Users:** search by name, @username, 8-digit ID or email; filters (hosts, restricted, banned, staff); a detail card with diamonds, total spent, gifts, host info, history, reports and payments; Warn, Restrict 24 h, Ban 7 days, Ban, and **Lift restriction**. Each action asks for a reason the person sees.
- **Hosts:** ID check, agency, live time, beans, status; Suspend (ends their live) / Restore with a reason.
- **Live rooms:** everyone live now with viewers, start time, diamonds and report flags; Watch or **End live** with a reason.
- **Payments:** every purchase with buyer, amount, diamonds, provider and status; search by buyer, ID, payment id or Stripe reference.
- Database: `20261105020000_admin_console.sql` (applied live): `admin_users`, `admin_user_detail`, `admin_lift_restriction`, `admin_hosts`, `admin_set_host_status`, `admin_live_rooms`, `admin_end_live`, `admin_payments`; admins only, audited, tested.

## 0.13.37 — GraphQL API and n8n automations

- **GraphQL:** Supabase `pg_graphql` at `/graphql/v1` with the user's token, the same grants and row level security as REST. App client `useGraphQL()` (`src/lib/graphql.ts`, tested).
- **n8n on Render** (`render.yaml` → `zynalive-n8n`, n8n 2.45.0, 1 GB disk) with three workflows in `automation/n8n/`: owner alert on new host applications, agency requests, withdrawals, refunds, reports and tickets; daily report; waiting-queue reminder every 3 h.
- **Least privilege:** n8n reads only the totals views `automation.pending_queue` and `automation.daily_kpis` through its own read-only role; never a service key. Database → n8n events (ids only) are signed and off until configured; they can't block inserts.
- Database: `20261105010000_graphql_automation.sql`; tests in `10_must_pass.sql`. Architecture and setup: `docs/GRAPHQL_N8N.md`.

## 0.13.36 — Pages needed before launch

- **Open-source licences** (Settings → About): all 897 shipped packages with version and licence, searchable. Generated by `npm run licences` (`scripts/licences.mjs` → `src/lib/licences.json`).
- **Download my data** (Settings → Privacy): a JSON file of your own data (profile, wallet, purchases, gifts, follows, DMs, chat, notifications, tickets, host and agency details, videos). Website downloads directly; the phone app opens the website page. `export_my_data()`: own rows only, 3 a day, audited.
- **ID check consent:** the host application tick box now asks for explicit consent to the CNIC read and face match, says photos are never stored, and how to withdraw.
- **Admin → Refunds:** pending refund requests with the payment, buyer, current balance and past refunds; Approve takes the diamonds back (`review_refund`), Deny tells the buyer. `refund_requests_admin()`.
- **Admin → Support:** Open / Answered / Closed tickets; reply (the user gets a notification) or close. `answer_support_ticket()`.
- Database: `20261104050000_launch_pages.sql` (applied live), must-pass tests added.

## 0.13.35 — Project docs and legal/privacy compliance pass

- New docs: `PRD.md`, `CODE_STYLE.md`, `DESIGN_SYSTEM.md`, `TESTING.md`; `ARCHITECTURE.md`, `DATABASE.md`, `SECURITY.md` updated. New `docs/legal/` (01–15): privacy, terms, GDPR, cookies, legal basis, marketing, deletion, retention, DPAs, disclosure, security, breach, IP, licences, payments.
- **Privacy Policy and Terms rewritten** (`/privacy`, `/terms`): every data type the app collects, legal bases, processors, transfers, retention, cookies, rights; SVIP subscription terms, agencies and resellers, IP, governing law. Terms now match the go-live setting.
- **Cookie consent:** website analytics only after Accept in a cookie banner; in-app "Usage analytics" switch in Settings → Privacy (`src/lib/consent.ts`, tested).
- **Account deletion v2:** also erases birth dates, push tokens, agency-request contact details, extra photos, profile views, fan club, party seats, DM preferences, notification settings, videos and reseller listings (`20261104040000_account_deletion_v2.sql`, tests in `30_account_deletion.sql`).
- **SVIP and store billing:** card checkout for SVIP only on the website and APK (`canPayOutsideStore`); store apps show "not available in this app yet". Subscription disclosure (price, renewal, cancellation, Terms link) under the buy button.
- **LICENSE** replaced: the Expo template's MIT notice is now an all-rights-reserved notice. `scripts/licence-scan.py` added (1,668 packages, no conflicts).

## 0.13.34 — Launch checklist pass

- Custom **404 page** (`src/app/+not-found.tsx`): broken or old links show "This page doesn't exist" with Go to Zynalive / Go back, instead of the default unmatched-route screen.
- Security advisor fix: `_diamond_check_amount` gets a fixed `search_path` (`20261104030000_harden_search_path.sql`).
- Checklist status (login, reset, email verification, states, validation, rate limits, backups, RLS, keys, layout, 404, analytics, error tracking, privacy, terms, delete account, onboarding): see the 0.13.34 notes in REMAINING_WORK.md.

## 0.13.33 — Each page loads when you open it

- Web: Expo Router async routes are on (`app.json`), so every screen is its own file and downloads only when you open it (66 chunks instead of one 4.6 MB bundle). `build:web` exports with `--clear`.
- LiveKit (the live-video library) moved out of the startup download into one on-demand chunk (`src/components/LiveKitParts.ts` + `LiveLazy.tsx`), fetched the first time a live room, party or host live opens. Startup JavaScript: 4.2 MB → 3.4 MB (about 900 KB compressed). `useElapsed` moved to `src/lib/useElapsed.ts`.
- Rule added to AGENTS.md: load pages on demand; import LiveKit parts only through `LiveLazy`.

## 0.13.32 — Agency portal and reseller center on their own web addresses

- The agency portal is at **agency.zynalive.com** and the reseller center at **reseller.zynalive.com** (new `vercel.json` host redirect and `subdomainHome`).
- The phone app no longer shows them inside the app: Me → Agency portal / Reseller center open the web address in the browser, and the in-app routes show an "Open on the web" page. The web app keeps both screens.

## 0.13.31 — Agencies for everyone: Admin, Agency owner, Hosts & users

- **Hosts & users:** Me → **Agency** opens a hub with two paths: **Join an agency** (hosts, with the 4-digit code) and **Create an agency** (18+). Join now has four code boxes and shows the agency's name and host count before you join ("Found"), via `agency_preview` (20 looks per 10 minutes).
- **Agency owner:** **Create an agency** is a 3-step request (name, WhatsApp, city; ID verified and 18+ required) → In review (cancel any time) → approved. The agency portal gets quick tiles: Approve, Hosts, Withdraw, Share.
- **Admin:** Agencies has totals, tabs for Requests / Active / Suspended, **Approve / Reject** for requests (approval creates the agency, its code and makes the applicant the owner; the applicant gets a notification) and **Suspend / Reactivate** for agencies.
- New button style `softDanger` (red outline) for Reject, Cancel request and Suspend; buttons on these screens carry icons (Figma "Agency · 3 versions", polished buttons).
- Database: `agency_requests` (own rows readable, admins read all, no client writes), `request_agency`, `cancel_agency_request`, `agency_requests_admin`, `review_agency_request`, `set_agency_status`, `agency_preview`. Must-pass tests added.

## 0.13.30 — Join an agency page

- Me → **Join an agency** now opens its own page instead of "Become a host".
- Hosts without an agency type the agency's 4-digit code and join (`join_agency`); hosts already in one see their agency's name (`my_agency`) and contact support to move. Non-hosts are told to pass the host check first; agency staff are sent to their agency.
- Database: `join_agency`, `my_agency` (security definer, signed-in users only). Must-pass tests added.

## 0.13.29 — Names swapped: SVIP is the monthly membership, VIP is the earned level

- The monthly paid membership is now **SVIP** (tiers SVIP, Super SVIP, Diamond SVIP) at `/svip`; Me → "SVIP membership".
- The permanent level from diamonds bought is now **VIP** (VIP 1–6, VIP medal, VIP gifts…) at `/vip`; Me → "VIP".
- Same rename in Admin (SVIP membership prices), the Stripe product names and messages (`vip` function), and the Figma kit and screens. Internal keys (`vip_memberships`, tiers `vip/super/diamond`, `svip.ts`) are unchanged.

## 0.13.28 — VIP membership (monthly, Stripe)

- New **VIP** screen (Figma "VIP & SVIP"): tabs for VIP, Super VIP and Diamond VIP, each in its own colours, with the tier card, the 12 privileges (6 / 9 / 12 unlocked) and a button to buy or manage. Reached from Me → VIP membership and from the SVIP screen (and SVIP from VIP).
- Buying opens a Stripe subscription Checkout (`vip` Edge Function, `action: 'checkout'`) at the owner's monthly price; "Manage VIP" opens the Stripe Customer Portal (`action: 'portal'`). The membership is written only by `stripe-webhook` from Stripe's own `customer.subscription.*` events (`internal_set_vip`); refunds and disputes of VIP invoices no longer reach the coin code.
- Admin → Settings → **VIP membership prices** (Rs/month per tier). Empty = "coming soon"; VIP stays off sale until prices are set.
- Database: `vip_memberships` (read your own row only; no client writes), `vip_tier(user)` (tier only, for badges), `platform_settings.vip_plans`. Must-pass tests added.

## 0.13.27 — SVIP screen from the Figma glass kit

- New SVIP screen (Figma "SVIP · earned levels"): night background with gold, a status card with the gold hexagon medal (your level), progress to the next level ("12,400 / 50,000 diamonds · 37,600 to V4"), V1–V6 level chips, the six perks with unlocked / locked states, and a gold "Buy diamonds to level up" button.
- Perks renamed to match the design: SVIP medal (V1), Honour name colour (V2), Entrance banner (V3), Honour frame (V4), SVIP gifts (V5), Personal manager (V6). Still display only.
- VIP membership (monthly tiers) is designed in Figma and kept separate from SVIP; it needs prices and Stripe Billing before it is built.

## 0.13.26 — Host dock and Tools card (polish batch 1)

- The host's side rail is replaced by the Figma **Host dock**: one glass pill at the bottom right with PK, Mic (cyan ring while on) and the Tools button.
- The Tools button opens a glass **Host tools** card just above the dock (3×3): Flip, HD, Beauty, Guests (red dot for requests), Share, Mirror, Comments, Recorder, Newcomers. The screen dims behind it; tapping outside or the × closes it. Comments and Newcomers open their panels as before.
- The host's chat sits above the dock. In a PK battle the dock and card sit on the host's half of the video.

## 0.13.25 — Live room from the Figma glass kit (viewer + host)

- **Viewer:** the buttons move into a right-side glass rail (Like, Share, Join / Requested / Leave, More, gold Gift); "Say Hi…" runs the full width below.
- **Host:** a top bar (photo, name, LIVE time, viewers, power button to end), a stats card (Viewers, Beans, New fans since the live started, Live time) and a left-side glass rail: Flip, Mic, HD, Beauty, PK, Guests, ⋯ Tools. The ⋯ Tools sheet holds the rest: Share, Mirror, Comments, Recorder, Newcomers. The host has no message box (welcomes are in Tools → Newcomers). In a PK battle the rail shrinks to Mic, Beauty and Tools.
- **Beauty** (replaces Sticker): a panel with Beauty (Smooth, Brighten, Even tone, Slim face, Eyes, a strength slider, one-tap looks Natural / Soft glam / Clear) and Filters (Original, Natural, Warm, Cool, Vivid, Rose, Film, B&W, with intensity). Choices are remembered on the phone and previewed on the host's own screen; applying them to the broadcast needs native camera processing and comes with a new app build. A sticker set before can still be removed from Tools.
- **Chat (all live and party rooms):** each message shows the sender's photo, the name above (hosts in gold) and the text in a bubble. **Gift toasts** are a purple-pink card with the sender's photo, the gift in a gold circle and a big ×count.

## 0.13.24 — New Multi live and Audio live layouts (Figma glass kit)

- Multi live (video party) follows Figma Option A · Spotlight: the host's tile is wide on top with Host and LIVE badges, and the six guests sit in a 3-wide grid of glass tiles with seat numbers, name pills and a mute mark. Empty seats show "Tap to join".
- Audio live (voice party) has two seat layouts, and the host chooses: **Spotlight** (host big on top with voice waves, seats in rows of four) or **Round table** (host at a glass table, eight seats in a circle). The host picks it on the Go Live screen, or switches it in the room with the layout button; everyone in the room sees the change at once.
- Database: `rooms.party_layout` plus the host-only RPC `set_party_layout` (no client writes). Must-pass tests added.

## 0.13.23 — Parties and lives no longer fail when Upstash errors

- Party and live rooms showed "HTTP 500: internal": the Upstash token set in Supabase may not run scripts (`NOPERM evalsha`), so the rate limiter threw an error on every `livekit-token` call.
- `rateLimit` (`supabase/functions/_shared/redis.ts`) now falls back to the Postgres counter (`internal_rate_limit`) whenever Upstash fails, so an Upstash problem never breaks a request and limits stay on. Deployed to `livekit-token`; the other functions that rate-limit get it on their next deploy.

## 0.13.22 — Go Live cover follows the profile cover

- The room's `cover_url` is the front profile gallery photo, else the profile picture (`private.profile_cover_url`). Triggers keep it in step when the gallery or the profile picture changes, and a new room starts with it.
- Picking a cover on the Go Live screen (`set_room_cover`) also puts it at the front of the profile gallery (at the 6-photo limit the last photo makes room).
- Existing rooms took their owner's profile cover or picture. Must-pass tests added.

## 0.13.21 — New logo: Ring Z

- The cat logo is replaced by the Ring Z mark (a rounded white Z inside a ring, on the Aurora sky-blue-to-violet gradient), chosen by the client. Updated: app icon, Android adaptive icon (foreground, background, monochrome), splash and in-app logo, favicon and the website logo.
- The phone's home-screen icon only changes with a new APK build; everything else arrives by update.

## 0.13.20 — Updates apply straight away

- `useAutoUpdate()` (`src/lib/updates.ts`): the app checks for a new update when it opens and when it returns to the foreground (every 2 minutes at most), downloads it and reloads, so a published update no longer needs two restarts.

## 0.13.19 — Cleaner Home

- The event and PK banners sit at the top of Home, under the chips.
- The Featured row and the "Discover" heading are gone; featured IDs show as cover cards straight after the lives (and fill the page when nobody is live).
- Room and Discover cards drop the dark fade over the photo; names and titles carry a soft text shadow instead.

## 0.13.18 — TEST account avatars

- 25 drawn avatars (Aurora gradient orbs with the username's initial, `scripts/make_test_avatars.py`) served from `zynalive.com/avatars/test/`, set as the TEST accounts' photos. No photos of people.

## 0.13.17 — Discover grid always on Home

- Popular · All shows the Discover grid of featured IDs below the live grid too (live hosts left out there, they're already above), so Home is always full.

## 0.13.16 — Home shows the Featured people

- Fix: the Featured row (`PinnedProfiles`) was never placed on Home. It now sits above the live grid on Popular · All.
- When nobody is live, Home shows a slim "Go live" card and a **Discover** grid of big cover cards (pinned IDs, live hosts, Official and TEST accounts) instead of an empty box. `useFeatured()` / `openFeatured()` are shared by the row and the grid.

## 0.13.15 — Test accounts on Home

- `profiles.is_test` and owner-only `create_test_account(name, bio)`: test IDs with a **TEST** badge (no email, no sign-in, never live).
- Test IDs have their own 25 pin places beyond the 27 (`set_profile_pinned`); Home shows them after real people, live hosts and official accounts, and tapping one always opens its profile.
- 25 test accounts "Test 01"–"Test 25" created and pinned with the app's own covers.

## 0.13.14 — Featured row holds 27

- Pin limit and Featured row raised to 27 so all 25 Zynalive Official accounts show with two real IDs (`20261101050000_pin_limit_27.sql`). Real people first, live hosts still push official cards out.

## 0.13.13 — New Welcome sign-in screen

- Welcome (signed out) redesigned as a sign-in sheet over a dimmed wall of Zynalive covers: logo, wordmark, "Sign in to go live, chat and send gifts", big buttons (Google white, email on the Aurora gradient, Apple on iOS/web), a gold "Last used" tag, an OR row of round buttons (New account, Forgot password) and the 18+ terms line.
- The device remembers the last sign-in method (`auth.lastMethod` in AsyncStorage). Google/Apple sign-in moved into `useSSOSignIn()`, shared with the email screens' buttons.

## 0.13.12 — Zynalive Official accounts

- `profiles.is_official` and owner-only `create_official_account(name, bio, avatar_url)`: Zynalive's own brand accounts (no email, no sign-in), with a real 8-digit ID and an **Official** badge on Home cards and profiles.
- Featured row order: real pinned IDs → hosts live now → official accounts → "Your spot" cards. A host going live pushes the last official card out automatically.
- 25 official accounts created and pinned (Zynalive Music, Gaming, Talent, …). Must-pass tests: only the owner creates them, nobody can mark themselves official.

## 0.13.11 — Featured row always full, real hosts first

- Home's Featured row always shows 25 cards: pinned IDs, then real hosts live right now (added automatically, most watched first), then "Your spot — go live" invite cards (tap → Go live).
- A host going live takes an invite card's place. No made-up accounts or people are shown.

## 0.13.10 — 25 real IDs on Home, on cover pictures

- Home's Featured row (was Verified) holds up to 25 pinned real IDs (was 20). Any active account can be pinned; the owner's verified tick is optional (shown when given) and removing it no longer unpins, shown as cover cards (cover picture, avatar, name, ID, LIVE tag).
- 12 cover pictures drawn for Zynalive by `make_covers.py` (aurora, galaxy, neon bokeh, synthwave, sunset, ocean, forest, desert, blossom, rain, brand mesh); no third-party images. Files in `assets/covers/`, names in `src/lib/covers.ts`.
- Owner picks a cover per pinned ID on their profile (Home cover); "Auto" uses the person's own cover photo, else a cover chosen from their ID.
- `pinned_profiles.cover` (name only, public read) and owner-only `set_pinned_cover(user, cover)`; must-pass tests for the limit and covers.

## 0.13.9 — Owner and agency owners withdraw like hosts

- When a host's withdrawal is paid, the agency's Rs 100 and the owner's Rs 400 (per 100,000 beans) are added to their Earnings as beans (4,000 and 16,000).
- They withdraw from the Earnings screen like hosts; everyone must be verified (Didit) to cash out; commission beans create no second share. A rejected withdrawal returns them.
- Earnings, earning entries and withdrawals now reference profiles (an agency owner doesn't need to host). Me shows Earnings to anyone with an Earnings balance.
- Agency portal: the commission card shows earned / pending and links to Earnings. The hand-recorded agency payouts from 0.13.8 are removed.

## 0.13.8 — Agency commission on withdrawals

- Per 100,000 beans withdrawn: host Rs 2,500, the host's agency Rs 100, owner Rs 400 (Rs 500 when the host has no agency).
- New setting `withdrawal.agency_pkr_per_coin` (0.001), editable in Admin → Settings with a live split preview.
- `withdrawals.agency_id` / `agency_amount_minor` recorded by `request_withdrawal`; earned once the withdrawal is paid.
- Agency portal: "Host withdrawal commission" card (owed, pending, paid). Admin → Agencies: commission totals and "Record commission paid".
- New table `agency_commission_payouts` (RLS on, no client access) and RPCs `agency_commission`, `agency_commission_list`, `record_agency_commission_payout`. Must-pass tests added.

## 0.13.7 — Didit webhook to the current spec

- **Signature checks now follow Didit's current scheme:**
  - `X-Signature-V2` (canonical JSON) first, then `X-Signature` (exact raw bytes), then the deprecated `X-Signature-Simple`.
  - The previous code computed `X-Signature` the old way, so real deliveries only matched the Simple fallback.
  - Rotated secrets (`*-Previous` headers) are accepted.
- **Freshness** now comes from the signed body `timestamp`, not the unsigned `X-Timestamp` header that a replay could refresh.
- **Dedupe is atomic:** an event is claimed first and released if processing fails, so Didit's retry is processed.
- **Events:** `data.updated` is handled like `status.updated`, by re-reading the decision. Entity, transaction and activity events are acknowledged and ignored.
- **Logs:** rejected deliveries record only the size and which headers were present, never identity data.

## 0.13.6 — Agency diamond balance

- **Agencies have their own diamond balance.**
  - The owner tops it up in Admin → Agencies, recording the rupees received (Rs 3,000 per 100,000 today). A negative amount takes diamonds back.
  - The agency's admins and managers see the balance in the Agency portal and send diamonds to buyers' Zynalive IDs from there. Agents can't.
- **Server rules:**
  - A send never goes over the balance, and a retried send never doubles.
  - A suspended agency can't send, and every movement is logged.
  - The buyer is notified "… added to your wallet by <agency>", and the Wallet history shows "Diamonds from an agency".
- **Shared form:** the send form and history are now one component (`DiamondTransfer.tsx`), used by both the Agency portal and the Reseller center.
- **Tests:** must-pass tests cover all of the above.

## 0.13.5 — Reseller stock

- Agencies and resellers now sell diamonds inside the app.
  - The owner sells them stock at a wholesale price (Rs 3,000 per 100,000 today) in Admin → Resellers → Add stock. The rupees received are recorded, and a negative amount takes stock back.
  - The reseller sends diamonds to a buyer's Zynalive ID from **Me → Reseller center**. It shows their stock, the send form and their history.
- Server rules:
  - Only the owner creates stock, and only active resellers can send.
  - A send can't exceed the stock, and a retried send never doubles.
  - Every movement is logged, and the buyer gets a notification.
- The Wallet history shows "Diamonds from an official reseller".
- Must-pass tests cover all of the above.

## 0.13.4 — Full gifts to hosts, withdrawal fee

- **Live settings:**
  - Gifts go 100% to the host; nothing goes to the stream pool or owner share at gift time.
  - 100,000 beans are worth Rs 3,000, and the host is paid Rs 2,500. That is a 16.67% withdrawal fee.
- **Withdrawal setting:** a new optional `value_pkr_per_coin` holds the bean value before the fee. `pkr_per_coin` stays the rate actually paid, so payouts and limits are unchanged.
- **Earnings:** shows "1 bean = Rs 0.03 · withdrawal fee 16.7% · you get Rs 0.025". For an amount, it shows "Value Rs 3,000 · fee Rs 500 · You get Rs 2,500".
- **Admin → Settings:** edits both the bean value and the host rate. The bean value can't be set below the host rate.

## 0.13.3 — Environment templates

- New `supabase/functions/.env.example` lists every Edge Function secret in groups: required, payments, host verification, optional. One `supabase secrets set --env-file` uploads them all.
- The root `.env.example` points to each template and adds `EXPO_PUBLIC_DISTRIBUTION`.

## 0.13.2 — Aurora loading screen

- The loading page sits on the Aurora background. The Kitty logo, unchanged, is inside a cyan-to-violet ring that slowly breathes, with three loading dots in cyan, violet and gold.
- The name is written in by a widening clip instead of a cover box, so no dark band shows over the glows.

## 0.13.1 — Aurora page layouts

Screens follow the Figma page "Aurora · All pages".
- **Sign in, sign up and reset password:**
  - A glass back button.
  - The form sits straight on the background, with no card.
  - Full-width "Continue with Google/Apple" buttons. On Sign in they come after the email form, under an "or" line.
- **Onboarding:**
  - "Step n of 2" with a cyan-to-violet progress bar and big titles. No card.
- **Chat:**
  - Your messages sit on the cyan-to-violet gradient.
  - A round gradient send button, and a glass message field.
- **Rankings:**
  - The top 3 stand on the background in glowing rings (gold for 1st).
  - Glass rows, with amounts in gold. Contributions amounts are gold too.
- **Events:**
  - The event running now is a big rose-to-violet card with a LIVE NOW tag and a Join button.
  - Other events get gradient icon tiles.
- **Stream ended:** a glowing check over a big centred title.
- **Earnings and Agency:** the balance and agency code sit on a warm amber-to-violet card with white text.
- **Resellers:** a WhatsApp-green "Message on WhatsApp" button and an outlined discount tag.
- **Settings rows:** each row gets a softly tinted icon tile.
- **Go live:** the selected mode's dot is cyan.
- **Party rooms:** the LIVE / VOICE / VIDEO tag text is white.

## 0.13.0 — Aurora dark

- The whole app now uses the chosen **Aurora dark** look (Figma: Page options → option B). A deep night background with cyan, violet and teal glows; frosted glass cards with bright edges; cyan-to-violet buttons with near-black text. It's a new theme preset, `aurora`, now Zynalive's default. Glass & sky and Midnight stay available for other brands.
- Home: a row of who's live, each photo in a glowing ring (tap to watch), above the two-column grid. Category chips are now glass pills.
- Me: a centred photo in a glowing cyan-to-violet ring, with the name and ID under it, then the glass menu groups.
- Live room: the gift button glows with the cyan-to-violet gradient, and the heart button is glass.
- Party: taken seats glow in cyan-to-violet rings that brighten while that person talks. The host's ring is gold.
- Text on cyan buttons and chips uses the theme's near-black, never hard-coded white. This affects Messages tiles, the quick menu, the verify-form checkbox and the dashboard Live pill.
- The splash and native controls are dark (`#070B14`).
- The floating tab bar and the computer sidebar are smoked glass on dark presets, not white. Sheets over live video stay solid, and the welcome screen's status bar follows the theme.

## 0.12.5 — Spotlight profile

- The public profile uses the chosen **Spotlight** design (Figma: Components → Option 3 · Spotlight), with no boxes: their photo blurred behind, a big centred photo with a glowing ring (red with "LIVE · viewers" while live; tap to watch), dots and tap-to-switch for gallery photos.
- Name with the blue tick, ID · @username · country, bio, then one row of chips: VIP level, Host, the agency name ("Zentro agency"), visitors.
- Fans · Following · Beans · Diamonds straight on the background with thin dividers; Contributions as a plain row.
- Videos · Lives · About as text tabs; About has basic information and the fan club.
- Follow, Chat and (while live) a gold Gift button float at the bottom with no bar behind them. Your own profile shows Edit profile and Share instead.

## 0.12.4 — Social profile

- **Photo gallery**: up to 6 profile photos (Edit profile → Profile photos; tap one to make it the cover or remove it). The first fills the top of the profile; thumbnails switch between them.
- **Visitors**: "608 visitors" on the cover (one visit per person per day; who visited stays private).
- Numbers: **Fans · Following · Beans** (received, hosts) **· Diamonds** (sent), plus **VIP** level and **Host** chips.
- **Agency card** with the host's agency name (e.g. "Zentro"), and the **Contributions** card (top gifters) under the profile card.
- Tabs **Profile · Videos · Lives**; Profile shows the bio and **Basic information** (country unless hidden, language, joined date) and the fan club.
- New `20261031020000_social_profile.sql` with must-pass tests. Figma: App glass kit → Public profile.

## 0.12.3 — Public profile in glass

- The profile others see: their own photo, blurred, as the cover fading into the sky; floating glass Back, Share and More (or Edit, on your own) buttons instead of the system header.
- Glass profile card with the photo (red live ring while live) overlapping the top, name with the blue tick, ID · @username · country, bio, Followers / Following / Friends, and Follow + Message (Edit profile + Share on your own).
- "Live now" banner, Videos / Lives / About as a glass segmented control, then the video grid. Block and Report stay under More.
- Figma App glass kit → "Public profile" preview.

## 0.12.2 — New Me tab

- Edit profile on the top left, Settings on the top right (glass icon buttons).
- Compact glass profile card: photo with frame button, name with the blue tick, ID, "View profile". The Friends / Following / Fans counts and the four tiles are gone.
- Menu in frosted glass groups with tinted icon tiles: **Creator Center** (or "Become a host") and **Event Center** · **Wallet** (diamond balance), **Earnings** (hosts, bean balance), **Item bag**, **Post** (share a video) · **SVIP**, **Task center**, **Fans group**, **Rankings**, **Videos** · Help, feedback, agency portal or "Join an agency", admin.
- The Figma App glass kit's Me screen matches.

## 0.12.1 — Blue tick for verified hosts

- A host who passed the ID check (Didit) now shows a **blue verified tick** next to their name instead of the "Host" pill: profiles, room cards, party rooms, the profile card, agency host lists and pinned profiles. The Hosting, verification-result and Me screens show the tick with "Verified host".
- One tick only: a verified host and an account the owner verified (`owner_verified_at`) show the same blue tick (screen readers say "Verified host" or "Verified account"). The Agency owner tag is unchanged.
- New `VerifiedTick` component; the Figma App glass kit's host badge is now the tick too.

## 0.12.0 — Glass components (needs app build 1.2.0)

- New Figma page **App glass kit**: buttons (Primary, Glass, Gold, Danger, Ghost × md/sm), icon buttons, chips, segmented control, inputs (default / focus / error), toggles, LIVE / viewers / Host / Agency owner / balance badges, card, list row + group, room card, diamond pack tiles, gift tiles, floating tab dock, bottom sheet, avatar ring, 16 icons, plus Wallet and Me screens built only from the kit.
- The app's shared components (`src/components/ui.tsx`) follow it: frosted fill, top-down sheen and bright hairline edge on cards, chips, segmented controls, icon buttons and glass buttons; gradient selected states; gradient Gold / Danger buttons and badges; a focus ring on inputs.
- Real backdrop blur (`expo-blur`) on the tab dock and bottom sheets on iPhone (and web, as before for the dock). Android keeps the frosted tint: its blur needs every screen wrapped in a blur target and costs performance on older phones.
- New theme tokens: `glassFill`, `glassSheen`, `glassEdge`, `accentGradient`, `goldGradient`, `dangerGradient` (per preset, so Midnight and white-label brands stay right).

## 0.11.5 — Fixes from review (payouts, resellers)

- `payouts-send` is reachable (gateway JWT check off, like the other functions); payouts queued with no provider connected go to the owner instead of showing "Sending" forever; batches of 5.
- A payout refused after an unanswered try can only be retried, never rejected or paid by hand (no double payment); a payout stuck after its last try goes to the owner instead of being taken again forever.
- The same payout account typed with spaces or dashes counts as the known account.
- Admin → Withdrawals: a refused payout can be marked paid by hand (with a reference).
- Earnings wakes a waiting payout once per visit and refreshes when it's sent.
- Second pass: a payout queued for automatic sending can't also be paid by hand or rejected; a stuck payout handed to the owner is audited and the host told; at least 2 tries so a retried payout is always taken; `+92 300…`, `92300…` and `0300…` count as the same account; a payout reference can't be blank; Earnings checks a "Sending" payout again every 20 s.
- Resellers: hidden in store builds even after an OTA update (update channel / iPhone), local WhatsApp numbers without the 0 are stored correctly, the list shows the real top discount.

## 0.11.4 — JazzCash / Easypaisa through official resellers

- No JazzCash/Easypaisa integration. Instead the Wallet has **"Pay with JazzCash or Easypaisa · 30% off"**: a list of official resellers (photo, ID, note, discount) with a **Message on WhatsApp** button that sends the user's Zynalive ID. The reseller takes the payment and sends the diamonds.
- Admin → **Resellers**: add or update by 8-digit ID + WhatsApp number, set the discount (30% by default), hide or remove. Banned accounts drop off the list.
- Shown on the website and the downloadable APK; hidden in Google Play / App Store builds (`EXPO_PUBLIC_DISTRIBUTION=store`), because store rules don't allow sending buyers to other ways to pay.
- New: `20261031010000_resellers.sql` with must-pass tests.

## 0.11.3 — Hosts cash out on their own

- **Automatic payouts**: a host's withdrawal is approved and sent with no admin when it's small (up to Rs 25,000, Rs 100,000 a day), goes to a JazzCash / Easypaisa / bank account that was already paid once, and the host isn't under review. The Earnings screen shows "Sending" then "Paid"; the first payout to a new account is still checked by the owner.
- Admin → Settings → **Automatic payouts**: turn on/off, payout provider, limits. Admin → Withdrawals shows automatic payouts and failed ones with **Retry payout**.
- New: `payouts-send` Edge Function and `_shared/payouts.ts` (provider interface, tested), `20261030040000_auto_payouts.sql`, must-pass tests (only the server can take or settle payouts; no double payment; limits, new accounts and hosts under review wait for the owner).
- **Not live yet**: no payout provider is connected (needs a business account with one, e.g. dLocal, Rafiki or Simpaisa), so it stays off. Apply the migration, deploy `payouts-send`, set `private.payout_config`.

## 0.11.2 — Recharge link for agency resellers

- **zynalive.com/recharge**: anyone pays by card (Stripe) for any Zynalive ID: enter the ID, check the name and photo, choose an amount, pay on the card page, done. `?id=<8 digits>` opens straight at the amount.
- **Agency reseller link** `zynalive.com/recharge?a=<agency code>`: shows "Recharge via <agency>" and every payment through it carries the agency, so the agency's margin (`purchase_split.agency_margin_bps`) is recorded. The Agency portal shows the link with a Share button.
- New `recharge` Edge Function (lookup + checkout, 15 lookups / 10 checkouts per visitor per 10 minutes) and `20261030030000_recharge_link.sql` (`internal_recharge_lookup`, `internal_create_recharge_payment`; banned and under-18 accounts can't be recharged). The Stripe page code is shared with `coins-checkout` (`_shared/checkout.ts`).

## 0.11.1 — Push notifications (app version 1.2.0)

- **Phone notifications** (`expo-notifications`, Expo push service): every in-app notification, new private messages, and **"<host> is live now"** for followers. Tapping one opens the live room, the chat or the notifications list.
- Followers get one "is live now" per host every 30 minutes at most (no spam on reconnects); followers who muted Lives or blocked the host get nothing.
- Settings → Notifications: new **Lives** and **Messages** switches (with PK battles and Events).
- The phone is unregistered on sign-out; dead tokens are removed automatically.
- New: `push-send` Edge Function, `20261030020000_push_notifications.sql` (push tokens, delivery through pg_net, `live_started` notifications), must-pass tests.

## 0.11.0 — In-app purchases (app version 1.2.0)

- **Buy diamonds with Google Play and the App Store** inside the Android and iPhone apps (`expo-iap`). The Wallet shows the store's own price in the buyer's currency; the website keeps Stripe. Purchases made while the app was closed or offline are credited the next time the Wallet opens.
- New Edge Functions: `iap-verify` (checks each purchase with Google or Apple before crediting, then consumes it on Play) and `store-notifications` (store refunds, confirmed with the store before diamonds are taken back).
- Database: `20261030010000_store_purchases.sql` (store product ids, store fee setting, `internal_credit_store_purchase`), with must-pass tests: credited once, can't be claimed by another account, minors refused, refunds reverse.
- App version 1.2.0 (new native module): older installs keep receiving 1.1.0 updates until they install the new build.
- Needs before it works: products `zynalive_diamonds_140/350/700/2000/7000` in Play Console and App Store Connect, and the store secrets in docs/ENVIRONMENT.md.

## 0.10.5 — Promote removed

- The **Promote** tool is gone from the host tools sheet (Other tools is now Guests, Comments, Recorder, Newcomers). No diamonds can be spent on promotion from the app; the unused server function `promote_live` stays so the tool can come back without a database change.
- Home → Popular no longer puts promoted lives first: recommended rooms, then your interests, then viewers.

## 0.10.4 — Host tools sheet

- The host's side rail is replaced by one **tools button** next to the chat box (red badge = people asking to join). It opens a sheet with **Room tools** (Share, Mirror, Flip, HD, Sticker, Mic, PK) and **Other tools** (Guests, Comments, Recorder, Newcomers, Promote).
- **Mirror**: mirror or un-mirror your own front-camera preview (viewers always see the camera as it is).
- **HD**: switch your camera between 1080p and 720p (720p saves data on a weak connection).
- **Sticker**: put one of 12 emoji stickers in the corner of your live, seen by everyone; removed when the live ends.
- **Comments**: who can comment (everyone / followers / off) and slow mode (5, 10 or 30 s); enforced on the server; the host and room admins can always comment.
- **Recorder**: start or stop saving your live as a replay (`live-record` function; needs the storage keys).
- **Newcomers**: people watching you for the first time, with a one-tap **Welcome** message in chat.
- **Promote**: pay 100 / 300 / 600 diamonds to be shown first on Discover for 10 / 30 / 60 minutes.
- Not built yet: Beauty (face filters), Sounds and Music, which need native video/audio processing in a new app build.

## 0.10.3 — Project values out of GitHub, no Quick start

- No real project values are written in the repository any more: `eas.json` and the preview-update workflow read the `EXPO_PUBLIC_*` values from EAS environment variables, `render.yaml` asks for `SUPABASE_URL`, the website's `/pay` and `/download` pages get the Supabase address at build time, and the docs use placeholders (`<project-ref>`). No secret keys were ever in the repository; these were the public app values. Older commits still contain them until the repository is private.
- README: the Quick start section is removed (setup lives in docs/HOSTING.md).

## 0.10.2 — Database and server functions live

- All 8 pending database updates are applied on the live project (bug, analysis and security fixes, IP blocks, privacy, onboarding + fan club, solo-live guests, live pause). IP 162.128.44.156 is blocked (linked to the banned account).
- Deployed: livekit-token, livekit-webhook, livekit-enforce, coins-checkout, stripe-webhook, pay-session, host-application, didit-session, didit-webhook, config-status.
- Edge functions show the under-18 checkout refusal as `under_18` (403) instead of a generic error.
- Removing or swapping a solo-live guest also switches off their camera and mic in LiveKit at once (`livekit-enforce`).

## 0.10.1 — Guests in solo lives, the no-face rule, store screenshots

- **Request to join a live**: viewers ask from the live's menu (Request to join live / Cancel / Leave guest spot). The host taps **Guests** on the right rail to accept, decline, swap or remove. One guest at a time; they appear in a corner tile with camera and mic, and every viewer sees both. Uses the party-room seats (`request_seat` / `approve_seat`, now one seat in a normal live); no requests during a PK battle, and a battle starting ends the guest's turn. `livekit-token` lets the seated guest publish camera + mic (**needs redeploy**).
- **No-face rule** (web/computer hosts): the browser checks the host's own camera on the device (MediaPipe face detector from the CDN; no video is sent anywhere). No face for 15 s shows a warning with a countdown; 45 s turns the camera off and pauses the live (`set_live_paused`, audited). Viewers see "<host> will be right back"; the host taps "I'm back, resume". The Android/iPhone apps don't detect faces yet (needs a native module in a new build); the pause screens work there too.
- **Store screenshots**: `npm run store:screenshots [brand]` draws 5 screenshots from the brand file (live, PK, party, gifts, safety) into `store/screenshots/<brand>/ios` (1320×2868) and `/android` (1080×1920). Illustrations with sample names and the mascot, no real people.

## 0.10.0 — Ideas from the iOS/Android page set (our look, not theirs)

- **Birthday check** (`/onboarding`): every account gives its birthday once (new sign-ups and, on next open, existing accounts). Under-18s see "Zynalive is for adults" and the server restricts them everywhere: `user_status()` reports them `restricted` (no live, gifts, messages, PK) and `internal_create_payment` refuses them (`under_18`). The date is private (`private.birthdates`); it can be set only once.
- **Interests**: after the birthday, people pick topics (Chat, Music, Gaming…); Popular shows those lives first after AI picks. Editable in Edit profile.
- **Big gifts**: gifts worth 999+ diamonds play a full-screen moment over the live (viewer, host and party rooms). The same gift sent again by the same person within 4 seconds adds up in one combo toast (×N).
- **Fan club**: a host's followers can join their fan club for free (card on the host's profile); members wear a ♥ Fan badge in that host's live chat.
- **Chat list options**: long-press a conversation in Messages to pin it to the top, mute it (no unread dot), or delete it for yourself (the other person keeps their copy).
- **Diamond history** in Wallet now lists everything that moved diamonds (gifts sent, frames, refunds, adjustments), not only purchases.
- Fix (unapplied migration `20261027010000_privacy_settings.sql`): other people's screens can now read `hide_from_nearby` and `hide_location`, so Nearby and the profile country actually respect them.
- Already in the app, so not rebuilt: search (Party tab), viewer mini profile, host live controls, End live / Log out confirms, live-ended summary, recharge result messages, withdrawal history, party guest seats. Not built: request-to-join in solo lives and no-face detection (bigger LiveKit / AI-worker projects).

## 0.9.99 — VIP tile on Me

- On Me, the Frames · Shop tile next to Diamonds is replaced by **VIP · Levels**, which opens the VIP cards. Frames are still reachable from the Frame badge on your photo, Profile frames and Item bag.

## 0.9.98 — Beans screen without the gift split

- The Beans (earnings) screen no longer shows the "Where each gift goes" box (host 90% / stream pool 5% / platform 5%). The split itself is unchanged (`platform_settings.gift_split`).

## 0.9.97 — Edit icon on your profile

- On your own profile, a pencil icon in the top-right corner (next to Share) opens Edit profile; the Edit profile button under your name is gone (Share stays).

## 0.9.96 — Profile without the About box

- Profiles no longer show the About box (ID, From, Hosting hours, Friends). The ID, country and Friends count are already in the header; hosts still show their Contribution card.

## 0.9.95 — Change password on the Password row

- Account management: the separate Change password box is gone. The Password row has a **Change** (or **Set**) button that opens the form right under it; Cancel closes it, and it closes itself after saving.

## 0.9.94 — Simpler settings pages

- Settings: the Language chips are removed (the app follows the phone's language; a choice saved earlier still applies).
- Privacy: the Blocked accounts row is removed there (it stays in Settings → Account).
- Account management: the Sign out / Delete account rows are removed there (they stay at the bottom of Settings).

## 0.9.92 — More privacy, account sign-in methods

- **Privacy** adds: *Hide my location* (no country on your profile or live card), *Message requests* (chats from people you don't follow wait in a "Message requests" folder in Messages until you reply or follow them; on by default), and *PK invites only from people I follow* (enforced in `invite_pk_battle`: `pk_invites_followers_only`).
- **Account management** shows every sign-in method with partly hidden addresses: email, **add a phone number** (SMS code), **connect Google / Apple**, password; plus safety tips and an account-ownership note before Delete account.
- The new columns are read in a way that keeps profiles and Messages working before migration `20261027010000_privacy_settings.sql` is applied.

## 0.9.91 — More settings

Settings → Account now has **Account management**, **Privacy**, **Blocked accounts** and **Notifications**; About has **About Zynalive** and **Clean cache**, and the app version shows at the bottom.

- **Account management** (`/account`): the email you sign in with, linked Google/Apple sign-ins, change or set a password (signs other devices out), Sign out and Delete account.
- **Privacy** (`/privacy-settings`): who can message me (Everyone / People I follow / No one, enforced by the server) and *Hide my lives from Nearby*.
- **Blocked accounts** (`/blocked`): everyone you've blocked, with Unblock (existing `unblock_user`).
- **Notifications** (`/notification-settings`): switch off PK battle and Events & rewards notifications; payment, withdrawal, verification and account notices stay on.
- **Clean cache**: clears screens saved on the phone and cached pictures; you stay signed in.
- Needs migration `20261027010000_privacy_settings.sql` (with the other pending ones) before Privacy and Notifications can save; until then they show an error, and everything else works.

## 0.9.90 — Sign-in screens: Kitty logo, clearer "extra step" error

- The sign-in, sign-up and password screens show the Kitty logo instead of the old "z" tile.
- When Clerk holds a new session on a task the app can't show (for example `choose-organization`, which appears when Organizations with "Membership required" is switched on in the Clerk dashboard), the error now names the step, e.g. "(step: choose-organization)".

## 0.9.89 — Design clean-up from the Figma review

- VIP cards 4–6 use ocean, deep-blue and night-navy instead of indigo/purple (`src/lib/svip.ts`); the website's PK tag is navy instead of purple.
- Figma: the Kitty logo is one component ("Brand / Logo") used everywhere, including Welcome and the Home header (one swap re-brands a white-label copy); stale duplicate screens and the overflowing Me screen are gone; every LIVE red is bound to the kit's `live` colour; the VIP designs use DM Sans; Computer — Home and the Welcome button use Glass & sky colours.

## 0.9.88 — IP blocks

- New `private.blocked_ips` list (addresses or ranges) and `public.check_request_ip()`, run by the API before every request (`pgrst.db_pre_request`): a blocked IP gets HTTP 403 for the app, the website and the Android app. Admins use `block_ip(ip, reason, user)` / `unblock_ip(ip)` (audited); clients can't read the list. Migration `20261026010000_ip_blocks.sql`, tests in `10_must_pass.sql`.
- The account of Zaib Alam (`user_3L1mGyFSqmHiNBGDLe1y4ZlkeLo`) is permanently banned; their IP 162.128.44.156 is to be blocked once the migration is applied.

## 0.9.87 — The app on computers

- In a computer browser (web, 1024px and wider) the app gets a **left sidebar** instead of the phone's floating bottom bar: the Kitty logo and name, Home · Party · Messages (with the unread dot) · Me with labels, a **Go live** button, and shortcuts to Diamonds, Rankings, Settings and Help & feedback. Hover highlights the row under the mouse.
- Home fills the space next to the sidebar: 5 columns of lives on wide screens (4 on tablets, 2 on phones). Phones and the Android app are unchanged.
- `src/lib/layout.ts`: `useIsDesktop()`, `useContentWidth()` and `SIDEBAR_WIDTH`; `DesktopSidebar` in `src/components/Menus.tsx`.

## 0.9.86 — Website in the app's look

- zynalive.com (all six pages) now matches the app: Glass & sky colours (sky background, frosted white cards, deep-blue buttons, navy text) instead of the old black site, the **Kitty** logo in the header and footer, and a light phone mock-up on the home page.
- Website wording uses the app's names: viewers buy **diamonds**, hosts get 90% of every gift as **beans**.

## 0.9.85 — New logo: Kitty

- The logo is now **Kitty**, a white cat face on the deep-blue tile whose nose is the red live dot (chosen over the Live Z and other ideas; Figma page "Logo — new", "Mascot ideas"). Master: `assets/logo-mark.svg`.
- Every icon is re-made from it: app icon, Android adaptive icon (the themed/monochrome one is the cat's silhouette with its face cut out), splash, favicon, `assets/logo.png`, and the website's `logo.png` and `og-image.png`.
- Launch screen: Kitty pops in with a little bounce and tilts its head, then "zynalive" is written out (no animation with Reduce Motion on).

## 0.9.84 — New logo: Live Z

- New Zynalive logo, chosen from four ideas made with the Figma design kit (page "Logo — new"): a round-ended white **Z** on the deep-blue gradient, with the red **live dot** and a **signal wave**.
- Replaced every icon from one master (`assets/logo-mark.svg`): app icon, Android adaptive icon (foreground, background, monochrome), splash, favicon, `assets/logo.png`, and the website's `logo.png` (Home Screen icon, download page, iPhone install profile) and `og-image.png` (link previews). The old purple icons are gone.
- The launch screen draws the new logo stroke by stroke (Z, then the dot and wave), matching the icon.
- Phones get the new app icon and splash with the next app build; the website and iPhone profile with the next web deploy.

## 0.9.83 — Install on iPhone

- **Settings → Install on iPhone** (only in Safari on iPhone/iPad, and hidden once opened from the Home Screen): downloads a configuration profile that puts the app's icon on the Home Screen and opens it full screen, like an app. iOS asks to **Allow**, then you finish in the Settings app (**Profile Downloaded → Install**); the app shows these steps. Other iPhone browsers are told to use Safari.
- The profile (`/ios.mobileconfig`) is built per brand during `build:web` (`scripts/ios-profile.mjs`) with the brand's name, icon and website, and served with the type iOS needs (`vercel.json`, `public/_headers`). It only adds the Home Screen icon; it changes nothing else on the phone and can be removed in Settings → General → VPN & Device Management.
- It's unsigned for now, so iOS labels it "Not Verified"; signing steps are in `docs/ENVIRONMENT.md`. The download page's iPhone answer links to it too.

## 0.9.82 — VIP as six cards

- The VIP page is now just the six level cards, **V1 to V6**, swiped sideways (the card in the middle grows, the others shrink and fade; it opens on your level). The V1–V6 list is gone.
- Each card, in its own shade of blue, holds everything about that level: the level number, Your level / Reached / Locked, what it's for, the diamonds it needs (and how many to go, with a progress bar on your next level), and every privilege it includes, with the one it adds marked NEW.
- Under the cards: "Level 3 of 6", **Buy diamonds**, and the note that privileges are coming soon.

## 0.9.81 — VIP, our own look

- The VIP page no longer copies other apps' dark "My VIP" layout (dark page, gold, swipe cards, dot line). It now uses the Glass & sky look: a deep-blue **Your VIP level** card (level badge, diamonds bought, progress bar, how many more to the next level, **Buy diamonds**), then **The VIP path**, V1 → V6 down the page joined by a line that fills as you climb.
- Levels go from light sky to night blue. Tap a level to open it (smooth expand): every privilege it includes, with the one it adds marked "new". The next level is open by default. Privileges are still "coming soon"; levels still come only from diamonds bought.

## 0.9.80 — My VIP swipes with the flow

- The VIP level cards now follow your finger: the card in the middle grows while its neighbours shrink and fade, the gem drifts slightly against the swipe, and the highlight on the V1–V6 line slides along with it.
- The level and its privileges switch as soon as you swipe past halfway (not after the swipe stops), with a short fade and a light tap on phones. Each level opens on the privilege it adds (V3 → Entrance effect).

## 0.9.79 — My VIP, V1–V6

- The SVIP screen is now **My VIP**, a dark page in the style of other live apps: swipe level cards **V1–V6** (each in its own metal colour, opening on your level), a V1…V6 dot line to jump between them, and a **privileges** panel with a large icon, title, description and a row of six privilege icons (locked ones show which level unlocks them).
- At the bottom: **Buy diamonds** (opens Diamonds) when the level isn't reached yet, with how many diamonds are left; otherwise "You're V#". Privileges are still "coming soon" — nothing is applied, and levels still come only from diamonds bought.

## 0.9.78 — SVIP, Task center, My fans, Item bag; Help & feedback

New rows on Me (after Hosting verification): **SVIP**, **Task center**, **My fans**, **Item bag**; "Help & support" is renamed **Help & feedback** (Me, Settings, screen title, all four languages).

- **SVIP** (`/svip`, `src/lib/svip.ts`): your level from the diamonds you've bought (purchases minus refunds/chargebacks, from your own ledger), progress to the next level, and the perks of SVIP 1–6. Perks are marked "coming soon" — nothing is applied yet.
- **Task center** (`/tasks`, `src/lib/tasks.ts`): today's tasks with real progress — follow someone, send 3 live-chat messages, send a gift, go live for 10 minutes — each with a shortcut. Rewards are "coming soon": diamonds only come from real payments, so tasks don't pay anything yet.
- **My fans** (`/fans`): everyone who follows you (shared `FansList`, also used by Messages → Fans).
- **Item bag** (`/item-bag`): the frames you own, days left, and Wear / Take off / Renew (uses the existing `equip_frame`). Hidden when a brand turns frames off.
- Read-only: no new tables or server functions.

## 0.9.77 — Profile frame button on Me

- A **✨ Frame** button sits on your photo on Me and opens the frames shop (tapping the photo itself still opens your profile). "Profile frames" stays in the menu, and its divider is fixed now that Videos is off.
- On Me, **Hosting verification** is now the first menu row, above Events and Rankings (shown until you're verified).

## 0.9.76 — Videos off for Zynalive

- `brands/zynalive/brand.json` → `"videos": false`: no Videos row on Me, no Videos/Lives tabs on profiles (they show About only, without a tab bar), no video notifications, and the video screens can't be opened. The code stays for other brands.

## 0.9.75 — Diamonds history at the top

- On the Diamonds screen, history is no longer at the bottom of the page: a **History** button at the top right opens **Purchase history** in a sheet: only diamond purchases ("Bought 500 diamonds") and their refunds — gifts you sent are not listed, and the All / Purchases / Gifts filter is gone.

## 0.9.74 — No more "Wallet"

- The Wallet rows are gone from Me and Settings. The 💎 **Diamonds** button on Me opens the buy-diamonds screen (now titled "Diamonds"); the 🫘 **Beans** button opens your earnings (titled "Beans") — or Hosting if you aren't a host yet. Wording that said "wallet" now says diamonds.

## 0.9.73 — Diamonds and beans

- What viewers buy and send as gifts is now called **Diamonds** (blue diamond icon); what hosts earn and withdraw is called **Beans** (golden bean icon). Wallet, gift sheet, frames, earnings, host live counter, host dashboard, Me, agency portal, admin withdrawal settings, Terms, Privacy, support answers, error messages (all four languages) and notifications use the new names.
- The names come from `brand.json` → `units`, so each client can call them what they like (`U`, `units()` in `src/lib/brand.ts`). Database names and money logic are unchanged.
- Diamond amounts are blue (not gold) next to the diamond icon; Figma designs updated to 💎 diamonds and 🫘 beans.

## 0.9.72 — Simpler Home

- Home goes straight from the topic chips to the grid of lives: the "following live" circles row and the big featured live card are gone (removed `GoLiveBubble` and `FeaturedRoomCard`). Going live stays on the + tab; followed hosts who are live are still on the bell.
- Figma page "Main screens — Glass & sky": Home, Me, Social profile, Wallet and Rankings.

## 0.9.71 — Zynalive back on Glass & sky

- The owner chose Glass & sky: `brands/zynalive/brand.json` → `"preset": "glass-sky"` (sky-blue screens, frosted cards, deep-blue buttons, navy live rooms, light status bar and splash). Midnight stays available for client brands.

## 0.9.70 — Social profile

- Tapping someone (Home, Party, chat, live-room profile card, rankings…) opens their **social profile** (`src/app/user/[id].tsx`): brand-colour cover, photo (live ring when they're live), name and badges, ID, @username and country, bio, Followers / Following / Friends, Follow · Message · ••• (or Edit profile · Share on your own), a "Live now" card, then tabs **Videos** (uploads), **Lives** (replays) and **About** (ID, country, hours live, top contributors). Video grids are 3 across (`src/components/ProfileMedia.tsx`); Videos and Lives hide when a brand turns videos off.
- On **Me**, tapping your photo or "View profile ›" opens your own social profile (frames are still under Frames).

## 0.9.69 — Frosted cards and batches B–D on every screen

Figma pages "Batch B — Social", "Batch C — Host & money" and "Batch D — Events, videos & admin".

- Works with both looks (Midnight and Glass & sky): cards, edges and shadows come from the theme.
- **Frosted cards everywhere**: every light-screen box (profile, party, contributions, wallet, host dashboard, earnings, frames, support, verify form, events, home banners, Me menu) is a frosted white card with a white edge and soft shadow (`glassBorder` token, `glassShadow`). Secondary buttons are white with a light-blue border; chips and segmented controls are frosted.
- **Batch B**: user profile on a frosted card with a frosted Follow/Message bar; chat bubbles (yours blue, theirs frosted); Party search pill and room rows; Contributions podium card; Messages tiles, chats, fans, gifts and notifications as frosted rows (notifications get type icons and unread dots); the gift sheet is dark navy over live video (`Sheet tone="live"`); PK score bar is blue vs red.
- **Batch C/D**: blue cards on Stream summary, Hosting and Earnings now use white text (readable on blue); Me card is frosted; events, videos and the command center use the frosted cards.

## 0.9.68 — Dark theme (Midnight), no pink

- **Zynalive is dark everywhere** (`brands/zynalive/brand.json` → `"preset": "midnight"`), matching the Figma design: near-black screens (`#0E0E10`), charcoal cards, white text, light-violet buttons with near-black text (5:1+), gold coins, red LIVE. Live rooms use the same palette.
- New `midnight` preset in `src/lib/theme.ts`; presets now say whether everyday screens are light or dark (`appearance`). `useTheme().scheme` and the new `appIsDark` follow it; the status bar, splash and root background turn dark for dark presets (`src/app/_layout.tsx`, `app.config.ts`). A client's own colour is lightened on a dark preset so text on it stays readable. `glass-sky` stays available for other brands.
- **No pink anywhere**: floating hearts now use the brand colour, red and gold; a test checks no preset contains pink. Bright white borders meant for frosted light cards (Welcome, sign-in back button) now use the theme border.

## 0.9.67 — Glass & sky look and white-label brands

Designed in Figma (file ZzfRLqjtUyE7KjeeFYnpz7: "Design kit", "New look — sample", "Batch A").

- **Sell to clients** (`docs/WHITE_LABEL.md`): `brands/<id>/brand.json` holds the name, logo text, tagline, website, support email, store ids, icons, theme and feature switches. `app.config.ts` builds the chosen brand (`BRAND=<id>`, default `zynalive`); `src/lib/brand.ts` gives screens `brand` and `hasFeature()`. Every in-app "Zynalive", support email and share link now comes from the brand.
- **Feature switches**: party rooms, PK battles, agencies, events, videos, rankings and frames can be turned off per brand; they disappear from tabs, menus, banners and notifications, and their screens can't be opened.
- **New look, Glass & sky** (replaces purple-to-pink): a sky-blue background on every screen, frosted white cards with a soft shadow, solid white inputs with a light-blue border, deep-blue pill buttons (white text 4.7:1+), navy text. Live rooms use the night version (navy, light sky-blue actions). A brand can set its own main colour (`theme.primary`).
- **Batch A screens**: Welcome (sky, dark wordmark, blue "Create account"), Sign in / Sign up / code / Finish profile / Reset password (back button + logo tile, big title, form on a frosted card, Google and Apple side by side), Settings (profile card, grouped frosted sections, Help & support), Edit profile and Terms/Privacy (frosted cards), Delete account (warning tile). Live hearts, "joined" lines and the launch logo use the new blue.

## 0.9.66 — Redesign v2 (live rooms first)

Built from the "Redesign v2" page in Figma (file ZzfRLqjtUyE7KjeeFYnpz7).

- **Host live**: a control rail on the right (Flip camera, Mic, Camera, Battle, Share; PK battles keep Flip/Mic/Camera), a live timer, a connection badge (Good / OK / Weak network / Reconnecting…), a "Your mic is off" reminder, and "Your camera is off" instead of a black screen. The back camera is no longer mirrored. The diamond counter no longer doubles after Reconnect. Shares use https://zynalive.com/live/<id> (tappable in WhatsApp).
- **Profile card** (`ProfileCard`): tap anyone in a live (chat name, host, top gifter) for their photo, ID, country, followers/following, Follow / Message / Profile; the host and room admins also get Mute 10m / Remove / Block (and Admin for the host); Report.
- **Hearts and "joined" lines** (`LiveReactions`): a heart button for viewers, floating hearts for everyone, and "✨ Name joined the live", over Supabase Realtime broadcast (display only, nothing stored). Viewers now see why a follow failed.
- **Welcome**: full purple-to-pink screen, white "Create account", outlined "I have an account". **Home**: a stories row ("Go live" + people you follow who are live) and the most watched live featured full width on Popular. **Me**: photo, name and counts on a soft gradient card; rounder tiles. **Wallet**: purple balance card; "Popular" and "Best value" tags (Popular is selected first). **Rankings**: top 3 on a gradient card. **Agency portal**: code on a gradient card.
- Not yet: beauty filters (needs a native filter library), a pinned chat message (needs a database change).

## 0.9.65 — Backend security fixes

From `docs/reports/SECURITY_AUDIT.md` (security-engineer agent). No Critical or High findings; these close the Medium and Low ones.

- **Kicked and banned people can't sneak back** (M1): every LiveKit join is checked against the database (kick/block → removed; no seat or muted → listen only), a room that's no longer live is closed in LiveKit, and an owner's ban from the command center closes the host's live at once. Shared logic in `_shared/livekit_enforce.ts` (with Deno tests).
- **Videos need the ID check** (M2), **the pay page only works for Zynalive's own payments** (M3, new `pay-session` function), **Supabase Auth tokens aren't users** (M4), **one CNIC, one host account** (M5, keyed hash with `CNIC_HASH_KEY`; reuse goes to review).
- **AI cost limits** (M6): 5 support tickets a day per person; the worker starts at most `AI_DAILY_JOB_LIMIT` AI jobs a day.
- **AI moderation** (L1): automatic warnings need 2+ different reporters and use a fixed text; untrusted-text fences can't be closed in any letter case; room titles are fenced.
- **Admins** (L2): banned or deleted owners lose admin rights; only a super admin can action a super admin.
- **Privacy** (L3–L5): agency staff no longer see reporters or payout accounts; translations of hidden chat are hidden; AI coaching moved to host-only `stream_coaching`.
- L6 Tor sign-ups get Global prices; L7 production site links only open the Zynalive app; L8 ffmpeg runs without secrets and reads local files only; L9 `verify_jwt = false` for every Clerk-authenticated function; L10 checkout and host applications fail closed if the rate counter breaks, the website can't be framed, a test fails if any `internal_*` function becomes callable by clients.
- Migration `20261019030000_security_fixes.sql` with must-pass tests.
- **Not live yet**: apply `20261019010000_bug_fixes.sql`, `20261019020000_analysis_fixes.sql`, then `20261019030000_security_fixes.sql`; deploy every Edge Function (they share the changed `_shared` code) including the new `pay-session`; set `CNIC_HASH_KEY`; turn off Supabase Auth sign-ups. The app and website changes need a new build/deploy.

## 0.9.64 — Fixes from the app analysis

From `docs/reports/APP_ANALYSIS.md` (the new `app-analyst` agent).

- **Fake host ID checks blocked** (H1): `host-application` runs Didit passive liveness on the "holding CNIC" photo, so a gallery, printed or on-screen photo no longer passes. Auto-approval needs ID, face match and liveness all Approved; anything else goes to a person (`liveness_failed` / `liveness_not_checked`).
- **Rate limits can't switch off** (H2): without Upstash, every Edge Function limit (checkout, LiveKit tokens, host applications 5/day, search, account deletion, payment checks, kicks) uses a Postgres counter, `internal_rate_limit`. Agency codes can no longer be guessed for free.
- **Busy lives are lighter** (M1, M2, M3): gift pop-ups load the gift list once and each sender's name once instead of 2 requests per gift per viewer. Home only hears lives starting (`streams` inserts) and ending (`rooms` leaving `live`), not every viewer-count change. Home draws 24 cards at a time and adds more as you scroll.
- **Wallet** (M4, M5, M6): if your country can't be read, it says prices couldn't load (with Try again) instead of showing US-dollar packs that fail at checkout. Countries without packs see "Coins aren't on sale in your country yet". After paying in the phone app, the wallet checks with Stripe right away and a few more times, instead of waiting for you to reopen it.
- **Paid but never credited** (L2): if saving the Stripe session on the payment failed, the Stripe webhook now links them from the session's `payment_id` metadata before crediting.
- **Dead lives** (L3) are also ended whenever someone goes live, not only when someone joins. **Viewer counts** (L4) are counted from who is in the live, so they're right while the host reconnects (and no longer count the recorder).
- `livekit-enforce` always answers `{ ok: true }` (L5), so it can't be used to check who is kicked or muted.
- **Offline and disabled states** (L6): Me, Host live, Stream summary and Edit profile say you're offline (with retry); Edit profile disables Save and photo changes offline and explains how to allow photo access. Chat says up front when you can't message someone (restricted account, or you blocked them) and has **Unblock**.
- People search uses trigram indexes (L7). A test now fails if any public table lacks row level security (L8). App `version` is 1.1.0, so over-the-air updates for this code don't reach older APKs that lack its native modules (L9).
- Docs: `avatars_base` in ENVIRONMENT, crediting paths in ARCHITECTURE/SECURITY, `my_region` advisor note removed, REMAINING_WORK status corrected (L1, L11).
- **Not live yet**: apply `20261019010000_bug_fixes.sql`, then `20261019020000_analysis_fixes.sql`, then deploy `livekit-webhook`, `livekit-enforce`, `host-application`, `stripe-webhook` and the other functions that use `_shared/redis.ts` (`coins-checkout`, `livekit-token`, `smart-search`, `didit-session`, `delete-account`, `payments-reconcile`). The app changes need a new build.

## 0.9.63 — Bug fixes

- **Kicked people leave the live at once** (new `livekit-enforce` Edge Function, called by the app after a kick, block, mute or seat removal): LiveKit disconnects kicked/blocked people and takes the microphone/camera from anyone without a seat, instead of waiting up to 2 hours for their token to run out. It only applies what the database already decided, so it can never grant access.
- **A late "room finished" no longer ends a new live**: the LiveKit webhook passes when the finished LiveKit room was created; events for a room older than the current live are ignored.
- **Stuck lives end**: a live whose host never connected to LiveKit for 10 minutes is ended (`streams.host_connected_at`), and **seats left behind** during the 20-second reconnect grace are freed on the next room event (no scheduler on the project, so LiveKit's join/leave events drive both sweeps).
- **No duplicate replays**: a host rejoining no longer starts a second recording of the same live.
- **Diamonds no longer reset to 0** when the host reopens the live screen after an app restart.
- **Profile photos** can only be set through `set_avatar()` from the user's own avatars folder (clients could set any address before).
- **DMs to strangers**: up to 3 messages until the other person replies or follows back (`wait_for_reply`).
- **Unread dot** on the Messages tab for unread DMs and notifications.
- **DM keyboard** no longer covers the message box on Android (edge-to-edge).
- `my_region()` no longer callable signed out; indexes for 16 unindexed foreign keys.
- Migration `20261019010000_bug_fixes.sql` with must-pass tests for each fix.
- **Not live yet** (the owner hasn't approved the database change): apply `20261019010000_bug_fixes.sql`, *then* deploy `livekit-webhook` and `livekit-enforce` (the new webhook calls the new function signature). Until then the app saves profile photos the old way and the kick/seat call fails quietly.

## 0.9.62 — Live-app look

- Redesigned to look like a live-streaming app instead of a generic template: actions are a purple-to-pink gradient taken from the app icon's purple (white text, at least 4.8:1 everywhere on the blend), LIVE tags are red, selected chips and tabs are purple, Party tags purple and PK tags gold. Big headings (display, h1) use the chunky Bricolage Grotesque brand face. Cards are rounder. The in-app logo (launch screen) now matches the purple icon, and the welcome/sign-in hero shows the app icon instead of abstract coloured blocks. Live video screens use a light purple-to-pink on black. `src/lib/theme.ts`, `ui.tsx` (Chip, Segmented, LiveBadge, Card), `RoomCard`, `LaunchScreen`, `AuthForm`; theme tests updated.

## 0.9.61 — White app

- The app is white: white screens, light grey cards, near-black text, a light glass tab bar and a white launch/splash screen. Actions use a deeper sky blue (`#0277BD`, white text, 4.8:1 on white) because the light sky blue is unreadable on white; light sky stays as the accent and gold stays the coin colour. Every text colour meets 4.5:1. Live video screens (live rooms, party rooms, going live, PK battles) stay dark. The Me tab now follows the white theme too. `src/lib/theme.ts` (`light` palette; `liveColors` = dark), tests updated. Android picks it up from the next build; the website keeps its dark look.

## 0.9.60 — Zynalive's own payment page

- Coins can be bought on Zynalive's own page (zynalive.com/pay) instead of Stripe's checkout page: the Zynalive look, the package and total, Stripe's secure card form (Payment Element) and a Pay button. `coins-checkout` creates the Checkout session in Elements mode and sends buyers there; the web app and Android app open it the same way as before, and coins are still credited only from what Stripe reports to the server. Turns on when the `STRIPE_PUBLISHABLE_KEY` secret is set (`config-status` shows `own_payment_page`); until then Stripe's hosted page is used. `payPageUrl` is unit-tested.

## 0.9.59 — Creator and agency links

- **creator.zynalive.com** opens the creator dashboard and **agency.zynalive.com** the agency portal (Vercel domains + `vercel.json` host redirects; after sign-in the app returns there, `src/lib/subdomain.ts`, unit-tested). The website's Creators and Agencies pages and footer link to them. The creator dashboard shows "Become a host" with an apply button to signed-in people who aren't hosts, instead of empty numbers.

## 0.9.58 — Smaller Android app

- The APK was 186 MB: it carried native code for four processor types, stored uncompressed. `expo-build-properties` now builds only for phone processors (`armeabi-v7a`, `arm64-v8a`; x86/x86_64 only ran on emulators) and compresses native libraries in the package (`useLegacyPackaging`). Preview APK `6934a22c`: **186 MB → 64 MB**; the website's download now points at it. Code shrinking (R8) stays off until it can be tested on a device, since it can break live video.

## 0.9.57 — Marketing website

- zynalive.com is now a full marketing site built from `site/` (shared layout, menu, footer and stylesheet; `scripts/web-landing.mjs` renders each page to `dist/<page>/index.html`): Home, **Download** (Android app, four-step install guide, Play Protect help), **Creators** (become a host: 90% of gift coins, payouts to Easypaisa/JazzCash/bank, how to apply), **Agencies** (agency code, portal, how to apply), **Safety** (protections, community rules, what to do, Pakistan emergency numbers) and **About** (values, contact). Works on phones with a no-script menu. Replaces `public/landing.html`; sitemap updated.
- Permanent APK hosting prepared: public `downloads` bucket (`20261018010000_downloads_bucket.sql`, applied) and the `apk-publish` Edge Function (deployed), which copies the EAS build in `platform_settings.android_apk` into Storage. Blocked by the Supabase free plan's 50 MB file limit (the APK is 186 MB), so `/download/android` still points at the Expo link until the project is on Pro (`docs/HOSTING.md` §5). Must-pass test: app users cannot change which APK the website offers.

## 0.9.56 — Android app download on zynalive.com

- The website has "Download for Android" buttons (hero, bottom band, FAQ) that open `/download/android`, a redirect in `vercel.json` to the current preview APK (EAS build `4e055c91`). Only that one line changes per build; the Expo link expires 2026-11-01 (`docs/HOSTING.md` §5).

## 0.9.55 — Zynalive agent team

- 35 Claude Code agents in `.claude/agents/`, one per role in the *ZynaLive Professional App Staff List* (Core Team, Business, Community, Marketing, Revenue, Data). Engineers can edit code and must meet the definition of done; advisors are read-only and write plans, policies and drafts. Index and how to use them: `docs/TEAM.md`.

## 0.9.54 — Sign-in finishes on new devices

- Signing in on a new device (Clerk's new-device check) or to an account with two-step verification used to stop at "Additional verification is required. Please use the web app" — on the web app itself, so those people could not sign in at all. Sign-in and password reset now show a code step (`src/components/SecondFactorStep.tsx`): an emailed code first, then SMS, authenticator app or backup code. Component test added.

## 0.9.53 — Payments stay consistent with Stripe

- Consistency audit of the live database: wallets match the coin ledger, every paid payment has its coins, no negative balances, rooms/streams/seats/viewers agree. The one problem: payments stuck in `pending` because coins depended only on Stripe's webhook, which has not reached the server.
- New Edge Function `payments-reconcile` (deployed): the Wallet asks the server to check the buyer's open payments with Stripe directly and credit (paid) or close (expired) them, using the same rule as the webhook (`_shared/payments.ts`, unit-tested). Payments that never got a Stripe page close after 2 hours (`20261017010000_payment_reconcile.sql`, applied; must-pass tests added).

## 0.9.52 — Website buttons open the app for signed-out visitors

- The website's "Open Zynalive" and "Start hosting" buttons go straight to the welcome screen (`/welcome`); for signed-in visitors a script points them at `/app` instead. The live site still showed an empty "app" page at `/app` for signed-out visitors after 0.9.51, so `/app` now also does a full-page jump to `/welcome` on the web when signed out.

## 0.9.51 — "Open Zynalive" works when signed out

- `/app` (the website's "Open Zynalive" buttons) sent everyone to Home, which is locked when signed out, so signed-out visitors were stuck on a black screen titled "app". It now opens the welcome screen when signed out and Home when signed in, with no header.

## 0.9.50 — No ads or ad tracking in the Android app

- The APK blocks the advertising-ID permissions (`com.google.android.gms.permission.AD_ID` and Android's Ad Services `ACCESS_ADSERVICES_AD_ID`/`_ATTRIBUTION`/`_TOPICS`) that Google libraries can add on their own, so no library inside the app can read the advertising ID or show personalised ads. The app has no ad SDK. In Play Console answer "Contains ads: No" and "Advertising ID: No". Takes effect from the next Android build.

## 0.9.49 — One payment per purchase

- A retried purchase (dropped connection, double tap, app restart) reuses the buyer's pending payment and its Stripe page instead of opening a second one (`20261015010000_checkout_reuse.sql`, `coins-checkout`). A page that was paid but not yet credited answers "being confirmed" rather than offering another page. Must-pass tests cover reuse, per-package payments, paid and stale payments. Migration applied and function deployed.
- `smart-search`, `delete-account`, `host-application` and `livekit-token` redeployed with the 0.9.46 CORS headers, so they work from the website too.

## 0.9.48 — Setup check

- New Edge Function `config-status` (GET): which secrets each feature needs and which are missing, plus Stripe test/live mode and `SITE_URL` — never secret values. Deployed. Checkout, Stripe webhook, live video, account deletion and host application are configured; Clerk webhook, Pinecone, Upstash and Resend are not.

## 0.9.47 — Wallet accessibility

- The app's content sits in one `<main>` landmark on the web (root layout `role="main"`).
- Coin package buttons set `aria-checked` (required for a radio on the web) and are named by their visible text ("2,000", "$26.99 · Big") instead of a separate label, fixing the two issues the accessibility audit reported.

## 0.9.46 — Server functions work from the website

- `_shared/cors.ts` now allows every header the Supabase SDK sends plus `x-region` (added by `functions.invoke({ region })`). Without it browsers rejected the preflight, so every server function failed on the web with "Failed to send a request to the Edge Function" (phones don't preflight). `coins-checkout` redeployed; the other browser-called functions (`smart-search`, `delete-account`, `host-application`, `livekit-token`) need the same redeploy.

## 0.9.45 — Wallet shows one currency

- The Wallet shows only the packages for the buyer's price region (`my_region()`, from the locked sign-up country; Global/USD if unknown), even if a session token reaches the database without the `authenticated` role, which made the anonymous policy return every region's packages.

## 0.9.44 — Checkout errors say what failed

- Server-function errors keep their HTTP status; error screens and the "Checkout unavailable" popup show it with the error code (e.g. "HTTP 500: internal") under the generic message, to diagnose the first web checkout.

## 0.9.43 — Stripe: coin checkout hardening

- Plan from Stripe's implementation planner recorded in `docs/ECONOMY.md` (coins → VIP membership → host payouts via Global Payouts → tax monitoring).
- `coins-checkout`: Adaptive Pricing, 30-minute expiry, idempotency key per payment. Payment methods stay Dashboard-driven (Link included).
- `stripe-webhook`: `checkout.session.expired` / `checkout.session.async_payment_failed` mark the pending payment failed via new `internal_fail_payment` (`20261013010000_payment_expired.sql`, service role only, must-pass tests: never touches a paid payment or its coins). Dispute `prevented` comparison typed for stripe@18.
- Applied to the hosted database; `coins-checkout` and `stripe-webhook` redeployed.

## 0.9.42 — zynalive.com website

- zynalive.com now opens on a website (`public/landing.html`) instead of the app: what Zynalive is, live streams, party rooms, PK battles, gifts, how to earn as a host, safety, FAQ, and links to privacy, terms and account deletion. Search-friendly: title, description, social preview, structured data, `robots.txt`, `sitemap.xml`.
- "Open Zynalive" goes to `/app`, a new route that sends people into the app. Signed-in visitors skip the website automatically.
- `npm run build:web` now also runs `scripts/web-landing.mjs` (website at `/`, app at every other path); `vercel.json` builds with it and rewrites to `app.html`.

## 0.9.41 — Error screens say what failed

- When an error has no friendly message, the error screen now also shows the technical reason in small print (e.g. "TypeError: Load failed"), so a screenshot tells us what went wrong. Added while diagnosing the first website deploy, where Home and Me showed only "Something went wrong" and no request reached Supabase.

## 0.9.40 — Live on Supabase

- Hosted database now has every migration: indexes and the smart search table applied directly; round 5, the gift hot-row fix, the rankings cache and the viral-live fix run by the owner in the SQL Editor (Supabase holds function replacements for a confirmation). Security advisor: nothing new.
- Deployed Edge Functions `smart-search` and `clerk-webhook`. `didit-session` / `didit-webhook` stay undeployed: no screen uses them since host sign-up moved to `host-application`.

## 0.9.39 — Packages installed twice removed

- `npm dedupe` plus the overrides below: 19 duplicate package copies removed (each now shares one copy).
- `package.json` `overrides`: every library now uses the app's single `react-native-url-polyfill` (4.x; Clerk and LiveKit each brought their own 2.x / 3.x, so the URL polyfill was installed and run three times) and single `@react-native-async-storage/async-storage` (2.2.0; Clerk's unused crypto-wallet sign-in code brought a second, older copy of this native module). JavaScript-only change, safe for an over-the-air update.
- New check `npm run check:duplicates` (`scripts/check-duplicates.mjs`, runs first in CI): fails if React, React Native, an Expo module or another native/app-critical package gets a second installed copy, or a package is listed in both dependencies and devDependencies. Project rule in `AGENTS.md`: reuse what exists instead of adding a duplicate.
- Remaining different versions are ones packages need on purpose (incompatible ranges) or belong to the separate `apps/` rewrite, which stays.

## 0.9.38 — Smart search (Pinecone)

- Party search finds live rooms by meaning in English, Urdu, Hindi or Roman Urdu ("cricket talk" → "Pakistan vs India match chat"): smart matches first, then the existing exact-word matches; plain word search if smart search is unavailable.
- When a live ends, viewers see "Watch something similar" (smart search on the room's title and category; falls back to the most-watched lives in the same category).
- AI worker (`search_sync.py`): every minute upserts changed live rooms into a Pinecone index with integrated embedding (`multilingual-e5-large`, created on first sync) and removes ended or banned/deleted hosts' rooms; `private.search_index_state` (`20261012010000_smart_search.sql`) tracks what was sent.
- New Edge Function `smart-search` (`{ q }` or `{ similarTo }`, 30/min via Upstash); the Pinecone key stays server-side. Privacy page lists Pinecone. Render Blueprint asks for `PINECONE_API_KEY`.
- Tests: Pinecone request shapes (create-for-model, NDJSON upsert, delete) with a stand-in server; the sync diff on real Postgres (add, unchanged, title change, ended, banned); Deno tests for request validation and hit parsing; app tests for ranking order and the fallback. Agent tests now also run here against a temporary Postgres (37 passed).

## 0.9.37 — Cloudflare Pages option for the website

- `public/_headers` (copied into `dist/` on export) gives Cloudflare Pages the same long-term caching of app files as `vercel.json`; `.node-version` pins Node 22 for hosted builds. `docs/HOSTING.md` step 3b: free, commercial-use hosting on Cloudflare Pages as an alternative to Vercel Pro.

## 0.9.36 — Easy hosting (step 4 of 4)

- `docs/HOSTING.md`: one page, step by step, for every piece: Supabase (database updates + function secrets), Vercel (website: import, 4 public variables, domain), Render (workers), Expo (phone app), and post-launch checks.
- `render.yaml`: Render Blueprint for the two always-on workers (AI agents, media), Docker, in Virginia next to the Supabase database; secrets are asked for once in the Render dashboard, none are stored in the repository; rebuilds only when `agents/` changes.
- README and architecture point to the guide.

## 0.9.35 — Full-size load test (step 3 of 4)

- Load test: new scenarios (join/leave lives, one viral live, gifts during a live PK battle, DMs, follows), a realistic mix and a step-up mode (`RAMP="25 50 100 200 400"`); the money check also verifies the PK battle score equals the gifts on each side. Results in `docs/LOAD_TEST.md`: ~1,800 requests/s peak on 4 cores, queueing beyond ~50 in flight.
- Viral lives: `20261010040000_viewer_event_hot_rows.sql` — join/leave events write the viewer count only when it changes (skipping while another event holds the row) and the peak only when it rises: one viral live 459 → 7,185 events/s, p95 340 → 13 ms. Must-pass tests cover counts, peaks, viewers and non-live rooms.

## 0.9.34 — Caching (step 2 of 4)

- Phone: each account's last screens are saved on the phone (AsyncStorage, ≤300 KB, under 12 h old) and loaded before the first screen, so reopening the app shows the last Home, Party, Wallet and Messages at once while fresh data loads. Sets/Maps survive saving. Another account starts empty; sign-out deletes the saved copy. Gift and frame catalogs stay fresh for 10 minutes instead of 30 s.
- Database: `get_rankings` serves a shared copy for 60 s (15 s for live viewers) from `private.rankings_cache` (`20261010030000_rankings_cache.sql`); load test 22 → 13,244 requests/s (2 s → 2.7 ms median).
- Tests: three new hook tests (cold start, account isolation and sign-out, catalog freshness) and must-pass cases for the rankings cache (private, served while fresh, recomputed when expired).

## 0.9.33 — Database indexes (step 1 of 4)

- `20261010020000_indexes.sql`: 21 indexes for foreign keys the app really looks up by (from Supabase's unindexed-foreign-key advisor, filtered to real query paths): seats, bans, seat requests, room admins, viewers and blocks by user; agency membership (used inside RLS); host applications per agency; streams per room; chat per stream; partial indexes on rooms' current stream/battle; "my" lists (event scores/results, reports, tickets, refunds, media views); report and AI-action lookups. Left out on purpose: tiny catalogs, admin-only reviewer columns and `gifts.room_id` (nothing reads it; gifts is the busiest write table). The 23 "unused index" advisor notes are kept: the hosted database is nearly empty, so nothing has used them yet.
- Load test gained `EXPLAIN=1` (AI coach chat count: 5.9 ms → 0.06 ms at 73k messages); throughput unchanged.

## 0.9.32 — Gifts to one host no longer queue

- `20261010010000_gift_hot_rows.sql`: a gift records the host's share, the stream totals and PK/event scores in `private.gift_tallies` and folds pending tallies in with `SKIP LOCKED`, so simultaneous gifts to one host (a viral PK battle) don't wait on each other. Withdrawals, clawbacks, ending a stream or PK battle and finalizing an event fold exactly first; `my_withdrawable_coins` counts unfolded tallies; `settle_my_earnings()` added and called by the Earnings screen.
- Load test: one-host gifts 234/s → 1,672/s, p95 561 ms → 54 ms; money checks (including host earnings = host shares and stream totals = coins gifted) pass. Must-pass tests cover tally privacy, settle, PK winner and stream totals with pending tallies.

## 0.9.31 — Database load test

- `supabase/tests/load/run.sh`: throwaway Postgres + real migrations, seeded viewers/hosts/follows, `pgbench` scenarios (feed, gifts, one-host gift storm, chat, mix) with RLS on, latency percentiles and a money check afterwards. Results and findings in `docs/LOAD_TEST.md`: gifts to a single host top out around 230/s (p95 0.56 s) because every gift updates that host's earnings row and the stream total.

## 0.9.30 — Party tab replaces Explore

- The bottom bar is Home · Party · Go live · Messages · Me. The Party tab opens the voice and video party rooms (search, Start a party); Home's search icon opens it too.
- The Explore screen and its shortcuts were removed; every one of those destinations is on Me (Events, Rankings, Wallet, Frames, Videos, Hosting, Support, Agency, Settings, Edit profile).

## 0.9.29 — New frontend, stage 1 (Bigo/Tango style)

- Home: big left-aligned feed switcher (Following · Popular · Nearby · New) with search and notifications; compact square category chips; a "Following · live now" row of followed hosts who are live; dense 2-column grid (8 px edge, 6 px gaps). The side menu, wordmark, wallet button and featured-host card left Home (all reachable from Explore and Me); `FeaturedHost` was removed.
- Live cards: LIVE (sound bars) / PK / Party tag, TOP 1–4 rank, name with badges, country flag, title and viewer count over a dark fade; 8 px corners.
- Live avatars and the notifications bell are calm: a solid sky ring and LIVE tag, no spinning or rippling rings.
- Explore: a service grid (four per row, flat icon squares in sky or gold) in two cards, Watch and You.
- Party: tighter list cards with 8–12 px corners and a flat search box.

## 0.9.28 — Clean premium look

- Flat design: the sky-blue "gradient" token is now solid sky blue and the glow token is transparent, so buttons, the LIVE badge, header cards and the Go-live button are flat everywhere and nothing glows.
- Headings use DM Sans Bold (tighter letter spacing); Bricolage Grotesque is kept only for the Zynalive wordmark (`fonts.brand`).
- Smaller corners: cards 12, live cover cards 8.
- Home: live cards with a quiet TOP badge and softer captions; the featured host card, event and PK banners are flat dark rows; Follow is a sky pill.
- Me: the four tiles are flat dark tiles with plain line icons; menu rows use plain grey line icons instead of coloured circles; no blue glow behind the header.
- Live room: solid gold gift button; slimmer flat PK score bar (sky vs gold) with a thin seam instead of a glowing one.

## 0.9.27 — expo-observe installed (not wired up yet)

- Added `expo-observe` (EAS Observe: startup, per-screen and error metrics). It has native code and loads its native module as soon as it is imported, so nothing imports it yet: installed preview APKs share this runtime version (`appVersion` policy) and would crash on an OTA that imports it. Wire it up together with the next APK (see `docs/REMAINING_WORK.md`).

## 0.9.26 — QA fixes from a full button audit

- Share buttons (agency code, profile, live room, host live, stream summary, video) did nothing in browsers without the Web Share API and threw an uncaught error; they now go through `shareMessage()` (`src/lib/share.ts`), which copies the text and says so when sharing isn't available.
- Buttons that only called `router.back()` did nothing when the screen was opened directly (cold deep link or a web refresh): Leave party, the host screen's "You're not live → Back", Edit profile → Save and Verify → Done now fall back to a sensible screen.
- An ended party's **Back to Party** dismisses to the Party tab instead of pushing a second tab navigator on top of the first.
- Stack back buttons were announced as "(tabs), back"; they now read "Go back" (`headerBackTitle` + minimal display mode in the root stack).
- The share icon on a profile header got a larger tap area.

## 0.9.25 — Bigo-style live room for viewers

- Top bar: host pill with photo, name and coins received this live, a sky-blue **+** to follow (hidden once you follow), today's top 3 gifters in their profile frames (gold/silver/bronze rings; tap → Contributions), viewer count circle and a close **X**. Coins and top gifters refresh as gifts arrive (at most every 2 s).
- PK battles: a thick score bar across the screen (my side sky blue, opponent gold, glowing seam, both scores), a **PK m:ss** timer tab, the two videos side by side (42% of the screen) and the chat underneath on black. The host screen uses the same bar with the timer under it.
- Bottom: **Say Hi…** box, a menu button (message the host, share, unfollow, report) and a gold gift button; the send button appears only while typing. Chat bubbles are dark rounded pills with sky-blue names.

## 0.9.24 — Black and light sky blue

- New app colours: black background with light sky blue (`#87CEFA`) for buttons, links, highlights, the LIVE badge and the active tab; one dark theme for every screen (`src/lib/theme.ts`). Filled sky-blue surfaces (buttons, badges, header cards) use near-black text for contrast. Gold stays the coin colour.
- The glass dock is now dark glass; Welcome/launch logo tiles, Explore shortcut tiles, the Me header glow and the Go-live screen moved from purple/pink to black and sky blue.
- `app.json`: splash, window and Android icon backgrounds are black too; those take effect with the next APK build (native settings can't change over the air).

## 0.9.23 — Me tab redesign

- Me is a dark page in the style of other live apps: settings and edit icons top right, a large centred photo wearing your profile frame (tap it to open the frame shop), name, ID, badges and bio, then Friends · Following · Fans, four coloured tiles (Coins → Wallet, Frames → shop, Agency → portal or how to join, Diamonds/Earn → Earnings or Hosting) and grouped rows with coloured round icons: Creator Center, Events, Rankings · Wallet, Profile frames, Videos, Hosting verification · Help & support, Feedback, Agency portal, Owner command center.

## 0.9.22 — Profile frames (coin shop)

- New **Profile frames** shop (Me → Profile frames): six frames (Rose Gold, Neon Violet, Emerald, Fire for 30 days; Royal Crown and Diamond forever, 300–5,000 coins). Preview any frame on your own photo, buy it with coins (confirmation first), and it's worn at once; wear, renew or take it off later. A short balance shows "Need N more coins · Recharge".
- Frames show around the photo on Me and on public profiles (`FramedAvatar`: gradient ring, glow, optional badge icon).
- Server side: `supabase/migrations/20261008010000_profile_frames.sql` (`buy_frame`, `equip_frame`, read-only tables for clients); must-pass tests for single charge on retry, catalog prices, no direct grants/equips, frozen wallets, expired frames and ledger rows. See ECONOMY.md.

## 0.9.21 — Me tab

- Removed "Start a live stream" from the Me menu; going live is the + button in the dock.

## 0.9.20 — Glass capsule dock

- The bottom navigation is a floating glass capsule: a rounded, see-through pill above the bottom edge with a bright edge, a top-down sheen and a soft purple shadow; the Go live button sits inside it. Web gets a real backdrop blur; phones get the translucent frosted look (true blur on Android needs a native blur module in the next APK). `useTabBarSpace()` covers the dock, so screens keep their content clear of it.

## 0.9.19 — Simpler Home

- Home no longer shows the Loop strip (followed hosts who are live) or the Verified row (owner-pinned profiles); live rooms start right under the category chips. Followed hosts who are live are still under the bell icon at the top. Owner pins and blue ticks are unchanged in the command center; nothing on Home displays the pins now.

## 0.9.18 — Bigo-style Go-live screen

- The Go-live tab is a full-screen camera (no tab bar) with a close button, a card holding the cover picture ("Edit") and an "Add a title to chat" field, swipeable `#category` chips, Flip / Cover / Creator Center tools, a large **Go LIVE** button and a mode switcher: **Multi-guest LIVE** (video party), **LIVE** (solo) and **Audio LIVE** (voice party), saved with `set_room_mode`.
- Flip picks the front or back camera, and the live broadcast uses the same one (`LiveStage` `facing`).

## 0.9.17 — Go live without an ID check

- Anyone can go live: the Go-live tab opens the camera with the cover, title and Go live button straight away. The first cover upload or go-live creates the user's room (`become_host`); there is no separate "Become a host" step.
- The ID check (Didit) is what makes someone a host: withdrawing gift earnings, the Host badge and the agency link. Hosted setting `host_verification.required_to_go_live` set to `false`; `required_to_withdraw` stays `true`. The server gate is unchanged, so an owner can turn the requirement back on in the command center.

## 0.9.16 — Navigation flow fixes

- "Go live" buttons on screens opened over the tabs (Hosting, Host dashboard, Videos, the ID check result) and the end of a live without a summary now return to the existing Go-live tab (`router.dismissTo`). Before, they pushed a second copy of the tab bar on top, so Back led to old screens.
- Stripe and Didit return pages go back to an open Wallet or Go-live screen instead of stacking a new one.
- Go-live tab: people who aren't hosts yet go straight to the ID check when it's required to go live (approval makes them a host), instead of tapping "Become a host" first. The ID-check result's last button reads "Done", since it isn't always opened from Hosting.

## 0.9.15 — Six-box code entry (OTP)

- Verification codes (email sign-up, phone/email when finishing sign-up, password reset) use six animated boxes (`src/components/OtpInput.tsx`): digits only, paste and SMS/email autofill fill all boxes, a wrong code shakes the row, and sign-up codes submit by themselves at the sixth digit.

## 0.9.14 — Faster reopen, sign-in icons

- Reopening the app while signed in no longer waits on the logo: Clerk's resource cache (`__experimental_resourceCache`, native only) restores the session from the phone, and the logo shows only while Clerk is actually loading (the 0.9 s minimum is gone).
- Google and Apple sign-in buttons show their logos.

## 0.9.13 — Pages remember their data

- Opening a page you saw in the last 30 seconds shows it instantly without asking the server again; older pages show their last data at once and refresh quietly. Returning to a tab no longer reloads it unless its data is over 30 seconds old.
- Remembered: Home, Me, Party tab, Messages (chats, notifications, fans, gifts), Wallet, Earnings, profiles, Rankings (per tab), Events, Videos, Host dashboard, Agency, Support, Contributions, Verified row, gift catalogue.
- Pull-to-refresh and live changes (realtime) always fetch fresh data; the memory is cleared when the signed-in account changes (`clearAsyncCache`). Tests in `src/lib/__tests__/hooks.test.tsx`.

## 0.9.12 — UI/UX review quick fixes

From a senior UI/UX review (score 5.5/10; full report kept outside the repo):
- Host live: the top bar is two rows so End, Share and Battle fit on 360 dp phones; diamonds use the app's icon; dark share button over video.
- "Are you sure?" before sign-out, ending a live from Go live, removing/blocking someone from a room, removing a room admin, and owner actions (reject proposal, restrict, approve/decline host, reject withdrawal, cancel event). Shared `confirmAction()` in `src/lib/alert`.
- Removed developer leftovers: "Menu styles" in Settings, the feedback setup alert (row hidden unless configured), the Clerk "Organizations" message, "Playback not configured", and the "Coming soon" call buttons (chat header now has Report / Block).
- New Terms of Service page (`/terms`, public) linked from sign-up and Settings; privacy and account-deletion pages give the right path (Me → Settings → Delete account).
- Home: live rooms come first; the event and PK banners sit after the first two rows; dev caption removed.
- PK battle: the split video fills ~58% of the screen instead of a fixed 300 px.
- Readability: gift prices, room-card name scrim, wallet and earnings cards use `LinearGradient` (CSS gradients didn't render on web); Earnings shows "90 coins (90%)"; Verify identity opens Hosting; larger Follow tap areas.

## 0.9.11 — Faster start-up and lives (speed audit)

From an AI speed audit (DB queries measured at under 12 ms; waits come from the us-east-1 round trip):
- Start-up: the 2.3 s minimum launch page is now 0.9 s and the app loads underneath it.
- Watch live: one round trip instead of four; the LiveKit token is requested in parallel with the room; follow state loads alongside.
- Party room: one round trip (names embedded with seats/requests; the duplicate `mode` query is gone); the viewer token is requested in parallel.
- Edge functions run in us-east-1 next to the database (`invokeFn` region); `livekit-token` (deployed v12) does all its reads at once.
- Home cards fade in faster (max 150 ms stagger); ID photos upload at 1200 px (about 40% smaller).

## 0.9.10 — Faster loading

The database is in us-east-1, so every request from Pakistan costs ~0.5 s round trip; screens that made requests one after another felt slow.
- Home loads in one round trip (was two): Popular, Following, Nearby and New are cut from one list of up to 200 live rooms.
- Start-up loads the profile and host row together (was one after the other).
- Home and Me show their last result instantly when reopened during the session, then refresh (`useAsync(..., cacheKey)`, memory only, keyed by user).

## 0.9.9 — 50-user run (every corner)

50 simulated users (viewers, hosts, party guests, agencies, owners, abusers) walked every screen. Fixes:

Server (migration `20261005040000_round5_fixes.sql`, copy-paste `docs/sql/apply_round5_fixes.sql`):
- Host auto-approval is **off by default**: a fully Didit-approved application waits for the owner (`in_review`, reason `liveness_not_checked`) unless `host_verification.auto_approve` is `true`.
- Blocks: `block_user` / `unblock_user` RPCs; blocking removes follows both ways; DMs and new follows are refused across a block either way; deleted accounts can't be followed.
- Banning an account clears its blue tick and Home pin; deleting an account frees its party seats; rankings skip deleted and banned accounts.
- Withdrawals: `my_withdrawable_coins()` (balance minus gifts still in the hold window); an approved withdrawal whose payout failed can be rejected (coins return); hosts are notified when paid.
- Payments: a dispute closed in our favour (`won`, `warning_closed`, `prevented`) unfreezes the wallet when no other dispute is open; refunds only for paid payments.
- PK battles: both rooms locked in order and must be solo lives; late accepts and late gifts after the timer don't count.
- Realtime now carries `room_bans` (a removed viewer leaves at once) and `streams`; uploads stuck "awaiting upload" for over a day expire.
- `livekit-token` (deployed v10): restricted accounts can watch but not publish.

App:
- Party: the mic starts only once connected and only when not muted; Decline/Approve can't double-fire; a failed mute save puts the mic back.
- Watching: the room status drives the token; a host removal shows "The host removed you" instead of a frozen video; Close always has somewhere to go.
- Home: Following uses followed hosts' live rooms, Newest is by start time, Nearby joins popular and newest in your country, rooms open by mode (party vs live).
- Me: errors show instead of zeros; "Diamonds earned" is lifetime; the badge says pending/declined/not verified; suspended hosts keep Withdraw.
- Wallet: a cancelled checkout no longer shows "waiting for payment"; web shows the Stripe result. Earnings shows what can be withdrawn now and checks the amount before sending.
- Notifications open the right screen (videos, events, verification). Blocking from a profile uses the server RPC; follower counts move with the Follow button.
- Owner tools: confirmations before bans, approving AI proposals and withdrawals; proposals show names; saving the withdrawal rate keeps `hold_days`.
- Sign-in/up/reset handle Clerk session tasks; local phone numbers (0300…) become +92; Resend on the finish-sign-up code screen; Urdu/RTL applies from launch.
- Web: confirmations work in the browser (`src/lib/alert.web.ts`). Settings opens as a screen; sign-out returns to start. Light-theme faint text has more contrast.

## 0.9.8 — Fourth AI review pass

- Owner verification has its own column (`profiles.owner_verified_at`, blue tick) instead of sharing `verified_at` with Didit (Host badge): a Didit result no longer undoes the owner's choice, and owner-verified non-hosts no longer show "Host". Pins need the owner tick; the pin limit counts only pins that show; deleting an account clears its tick and pin. Migration `20261005030000_owner_verified.sql` (copy-paste `docs/sql/apply_owner_verified.sql`).
- Home's Verified row refreshes with Home (pull-to-refresh, live changes); owner buttons update at once.
- Host live: Android Back asks before ending the live; End opens the summary once; Reconnect remounts the camera; opening your own room from another device opens the host screen instead of kicking your broadcast. The party host's X ends the party and opens the summary.
- Party: no endless loading in busy rooms; a muted guest rejoins as a viewer instead of an error; muted users get "You're muted" wording when asking for a seat.
- Sign-up: username length hint, Resend timer cleared, clearer offline/timeout messages; empty display names are backfilled.
- Chat: a ref guard stops same-frame double sends and keeps text typed while sending.
- Purple main buttons sharing a row (Follow, Verify ID) now take their full width; the PK opponent video no longer crashes the web build.

## 0.9.7 — Verified IDs pinned on Home

- Home shows a **Verified** row of accounts the owner pinned, whether or not they're live (tap: live room if live, otherwise their profile).
- Owner tools on any profile (owner/super admin only): **Verify ID** / **Remove verified**, **Pin to Home** / **Unpin from Home**. Only verified accounts can be pinned (max 20); removing verification unpins.
- Migration `20261005020000_pinned_profiles.sql` (copy-paste `docs/sql/apply_pinned_profiles.sql`); must-pass tests: users can't verify or pin themselves, can't write pins, only verified accounts pin, unverify unpins.

## 0.9.6 — Third AI review pass

Hosted project: `media.covers_base` set (covers failed with "not configured", which blocked every first live); `livekit-token` redeployed (muted users can't take a party mic). Review fixes, avatars and party-rooms SQL are applied on the hosted project.

Server (migration `20261005010000_round3_fixes.sql`, copy-paste `docs/sql/apply_round3_fixes.sql`):
- Gift `clawed_coins` and `idempotency_key` are no longer readable by clients (column grants).
- A room mute takes the person off their party seat and out of the queue; muted users can't be seated.
- A just-approved party guest no longer loses the seat when their old connection leaves (20-second grace).
- New profiles get `country` from their signup country, so Nearby works; empty display names are filled from the Clerk username.
- `request_translation`: app languages only, visible messages only, 30 per minute per user.

App:
- The floating tab bar no longer covers the bottom of Home, Me, Messages, Party and the Go-live button.
- Go live: profile errors show Retry instead of spinning; voice parties only need the microphone; blocked permissions open phone settings; "End live" is always reachable (Go live card, and the live/party screens when they can't connect).
- Live and viewer screens no longer reconnect on every re-render; a dropped connection shows Reconnect; raw SDK errors are replaced with friendly copy.
- Realtime handlers always see current state (fixes Home not showing the first live when nobody else is live).
- PK battles retry the auto-end if the network fails.
- Sign-up: Resend code / Change email; complete-sign-up checks the 8–20 character username; offline auth errors are friendly; Clerk's extra-step message shows instead of a spinner.
- Gift sheet: balance shows "…" until loaded and Send waits for it; old errors clear on close. Chat and Follow ignore double taps.
- Buying coins while checkout isn't deployed says "not configured yet" instead of "try again".
- Edit profile: Save waits for a photo upload; general save errors no longer show under Username.
- Tests: StateView pull-to-refresh, username rule, gift privacy, mute/seat rules, seat grace.

## 0.9.5 — Second AI review pass

Server (same copy-paste file, `docs/sql/apply_review_fixes.sql`, now covers both rounds):
- Clawback goes oldest gift first, records `gifts.clawed_coins` so no gift is clawed twice, locks host earnings in a fixed order, and flags hosts whose earnings were already withdrawn or requested.
- A payout method with no type is rejected; hosts with no recorded signup country keep withdrawals (older accounts).
- The legacy Didit path needs an *approved* agency application; an approved host is only demoted by a decline (the downgrade trigger is replaced by a rule in `internal_apply_host_verification`).
- Suspended room admins can't moderate; the room type can't change while live (`already_live`); leaving the LiveKit room frees your party seat and queue place; ending a stream ends or cancels its PK battle; gifts after a battle's clock runs out don't score.
- `clerk-webhook` no longer writes to deleted accounts.

App:
- Every loading, error and empty screen scrolls, with pull-to-refresh on errors.
- PK battles reliably end when the timer hits 0:00; re-tapping the same gift keeps its idempotency key.
- Party rooms: no reconnect/alert loop after a media error (one alert, with Reconnect); closing the party gives up your seat; other rooms' seat changes are ignored.
- Go live shows when the room is set to a voice/video party, with a switch back to a solo live.
- Home realtime is debounced and only refetches when the shown list would change; unknown user profiles show "This account doesn't exist"; event tabs never show the other tab's data; chat can't send while offline.
- Fixed a flaky DB test (agency code `9999` could collide with a random code).

## 0.9.4 — Security fixes from the AI app review (server side)

Migration `20261004030000_review_fixes.sql` (copy-paste version: `docs/sql/apply_review_fixes.sql`):
- Refunds/chargebacks of coins that were already gifted claw the host's share back from their earnings (newest gifts first); anything already withdrawn flags the host for review.
- Withdrawals: new gift earnings are held for `withdrawal.hold_days` (default 14) before they can be withdrawn; only in regions whose `features.withdrawals` is true; payout type must be easypaisa/jazzcash/bank with a 6–34 character account.
- Only the platform owner can assign a host to an agency (agency staff could claim any host and see their payouts).
- The legacy Didit session path needs an agency-linked host application first; a late Didit result for an older session can't demote an approved host.
- Room admins must follow the host and be active; re-adding an admin is a no-op.
- Kicking/blocking someone also removes them from their party seat and the seat queue.
- `clerk-webhook`: Clerk `user.updated` syncs only the email, so it no longer wipes the name/photo users set in the app.
- Tests: new must-pass cases for the hold window, region, payout validation, clawback, admin-must-follow, Didit demotion and kick-unseats.

## 0.9.3 — Fixes from the AI app review (app side)

Six AI reviewers audited sign-in, browsing, live/party rooms, money, host/agency tools and release readiness. App-side fixes:
- Accounts: switching accounts on one device never shows the previous user's profile, role or admin menus (`src/lib/profile.tsx`).
- Party rooms: an approved guest now connects with their guest token (stage only mounts with a token issued for the current role), so they can be heard; a dropped connection shows a retry instead of a silent spinner; mic/camera errors no longer loop token refreshes; viewer-count updates no longer refetch the room.
- Home no longer refetches the whole feed on every viewer join/leave anywhere.
- Host live: a stream ended elsewhere takes the host to the summary; an expired PK battle is ended once, not on every render; "Return to stream" / "Back to your live" open the party room for voice/video parties.
- Chat shows the newest 200 messages (was the oldest 200).
- Edit profile waits for your profile before showing the form, so Save can't blank your name/bio.
- Wallet, earnings and the gift sheet show an error instead of a 0 balance when loading fails; after checkout the wallet shows "Waiting for payment confirmation" until the coins land; a changed gift or quantity gets a new idempotency key; the host share shown comes from `gift_split`.
- Rankings never show/open the previous tab's rows; hosting shows "Not approved" / "Under review" instead of "Approved" for declined/pending hosts; Follow ignores double taps; notifications open immediately; featured host keeps the right follow state; Google sign-in waits 15s (was 6s) on slow networks; sign-up → complete-sign-up can't go back to a used code screen.
- Accessibility: form inputs are announced by their label; auth errors are announced.

## 0.9.2 — Voice and video party rooms

- Party tab → Start a party → Voice party (you + 8 guest seats, audio only), Video party (you + 6 guests on camera) or Solo live; then the usual Go live steps. Party rooms are listed first with a VOICE/VIDEO tag; opening a party from anywhere (including a live-room link) lands on `/party/[roomId]`.
- Party room (`src/app/party/[roomId].tsx`, `PartyStage`, `PartySeats`): host seat + guest grid (circles for voice, tiles for video) with speaking rings and mute badges; viewers ask for a seat, the host or a room admin approves/declines from Requests; guests mute or leave; host can remove a guest or end the party; chat and gifts as in a live.
- Backend: migration `20261004020000_party_rooms.sql` (seats, requests, RPCs, cleared on offline) and `livekit-token` accepts `as: 'guest'` — only a seated guest may publish (mic in voice, camera + mic in video); voice hosts publish mic only.
- Party mode is read with its own query, so the rest of the app keeps working before the migration is applied.

## 0.9.1 — Host and account screens match the design canvas

- Earnings: "Available diamonds" header and a "Where each gift goes" card read from `platform_settings.gift_split` (90 / 5 / 5 today); "Withdrawal history".
- Stream summary: "Stream ended · title · duration", Back to home and Share highlights.
- Public profile: Friends · Followers · Following row.
- Help & support: Ask AI support banner, Popular questions (tap to expand), "Still need help?" form.
- Edit profile: profile photo with Change photo (picked, cropped square, resized to 512px, uploaded to `avatars/<user id>/`). New migration `20261004010000_avatars.sql` adds the public `avatars` bucket where users can write only their own folder; applied to the hosted project 2026-10-05.

## 0.9.0 — Main screens match the design canvas

- Home: the "Your Loop" strip (your ring → go live, then followed hosts live now) and the PK Battle banner are always shown; an empty feed shows a small message inside the page instead of replacing it.
- Profile: Following / Fans / Friends tiles, both Coins and Diamonds cards (non-hosts get "Become a host"), and the canvas menu rows (Start a live stream, Host dashboard, Wallet & transactions…).
- Wallet: History tabs (All / Purchases / Gifts sent) with a status chip per row; "Pay with card" row (Stripe stays the only payment rail).
- Messages: New fans / Gifts / System shortcut tiles; New fans lists your followers, Gifts lists gifts received.
- New Host dashboard (`/host/dashboard`): today's live time, diamonds, new followers and peak viewers; weekly live-hours goal; room admins (add from your followers / remove, via `set_room_admin`); account standing; recent lives.

## 0.8.11 — App points at the live Supabase project

- `eas.json` (all build profiles) and the preview-update workflow pointed `EXPO_PUBLIC_SUPABASE_URL` at `<old project-ref>`, a project that no longer exists, so every screen showed "Something went wrong" after sign-in. They now use the `zynalive` project (`<project-ref>`, all 25 migrations applied) and its publishable key.
- Still needed on the servers (not code): Supabase → Authentication → Third-party auth → add Clerk (`<your Clerk domain>`), Clerk → Integrations → Supabase activated, and the edge functions (`livekit-token`, `coins-checkout`, webhooks…) deployed with their secrets — none are deployed yet.

## 0.8.10 — Google sign-in finishes in the app

- Google/Apple sign-in used to bounce back to the welcome screen ("Sign-in didn't finish"): the Clerk instance requires username, phone number (SMS-verified), password and first/last name, and Google only provides some of them, so Clerk left the sign-up at `missing_requirements` with no session.
- New screen `src/app/(auth)/complete-sign-up.tsx` ("Finish your profile") asks for exactly the fields Clerk still lists in `signUp.missingFields`, verifies the phone (or email) by code, then activates the session. Reached from Google/Apple (`SocialButtons`, `sso-callback`) and from the email sign-up form when its verification ends at `missing_requirements`.
- A session Clerk holds on a task (Organizations with "membership required") now shows a clear message instead of the generic timeout; the fix for that one is turning Organizations off in the Clerk dashboard.
- 4 new tests (`CompleteSignUp.test.tsx`); app tests 21/21.

## 0.8.9 — App tests

- The mobile app has automated tests: `npm test` (jest-expo + React Native Testing Library), also run in CI and part of the definition of done. 17 tests cover `Button` (press, disabled, tap haptic), `IconButton`, `Chip` selection, `TabBarItem`, the router `tabButton` focus logic (regression test for the `aria-selected` bug; verified to fail if the bug returns), the always-white theme and `shortTime`.
- Test fakes in `jest.setup.tsx`: haptics, Ionicons, safe-area context and AsyncStorage. `tsconfig.json` lists `jest` in `types` (TypeScript 6 no longer loads installed `@types` automatically).
- `shortTime` moved to `src/lib/time.ts`; `tabButton` moved to `src/components/Menus.tsx`, both so tests can import them. No behavior change.
- Full suite run on 3 Oct: app 17/17, database must-pass all passed (incl. concurrent duplicate gifts charged once), AI agents 34 passed / 1 skipped, API 27/27, API and web typechecks clean.

## 0.8.8 — 90-day plan

- `docs/plan/ZynaLive_90_Day_Plan.pdf`: the 90-day plan rebuilt with one concrete step per day (same eight phases and day ranges), each marked Done / Partly done / To do against the repo — 49 / 6 / 35. Generated by `docs/plan/plan_90_days.py`.
- Found while checking: Edit profile has no photo upload (avatars only come from Google/Apple sign-in); the Sentry organization in `app.json` is still a placeholder.

## 0.8.7 — Over-the-air updates installed

- `expo-updates` (~57.0.23) is installed; with the `runtimeVersion` / `updates.url` / channel config added earlier, the next native build can receive updates via `eas update --branch preview` (or `production`) without a rebuild. Builds made before this one cannot receive them. `runtimeVersion` follows `version` in `app.json`: bump it only when native code changes.

## 0.8.6 — Build roadmap

- `docs/BUILD_ROADMAP.md`: the Frontend, Backend and Full Stack roadmaps mapped onto Zynalive (what each step is here, where it lives, status, what to build next) plus a suggested build order.

## 0.8.5 — White app

- The app is always white now, whatever the phone's dark-mode setting: `useTheme()` returns the light palette, whose background is pure white (`#FFFFFF`) with lightly tinted surfaces; the purple/pink accents are unchanged. The light button gradient is the brand gradient (`#5B2A9E → #B341E0 → #FF6FB0`) so white button text stays readable.
- Live video screens (live room, host live, Go live camera) stay dark (`liveColors`) and now set light status-bar text; everything else uses dark status-bar text. Room-card and featured-host placeholders (no cover/avatar) stay dark like video.
- `app.json`: `userInterfaceStyle: light`, white splash and root background — these native settings take effect in the next build.
- Figma boards (`docs/design/`) regenerated in the white palette.

## 0.8.4 — Explore tab, rebuilt buttons

- **Explore tab** (`src/app/(tabs)/explore.tsx`): a tab, so the bar is Home · Explore · + Go live · Messages · Me — Party no longer has its own tab (it opens from Explore → Party rooms and Home → Search). Explore has a search button (→ party search) and shortcut tiles: Party rooms, Videos, Events, Rankings, Wallet, Become a host, Agency portal, Help & support, Edit profile, Settings. Rankings moved here from the Home header. Tab label translated (English, Urdu, Hindi, Bengali); tile descriptions fall back to English.
- **Home header**: the Rankings trophy is replaced by a Wallet button.
- **Tab bar buttons**: the active tab gets a tinted pill behind its icon, labels stay on one line (10px under 360px width), and the center Go live button uses the brand gradient.
- **Fix:** the active tab was never highlighted — the tab navigator reports focus as `aria-selected`, but the tab buttons only read `accessibilityState.selected`.
- **Figma boards**: `docs/design/screens/*.svg` (one per screen) and `docs/design/app-screens.svg` (all ten side by side) — logo loading → Welcome → Sign up → Verify email → Sign in → Reset password ×2 → Home → Explore → Notifications, drawn from the screen code with the theme tokens, app fonts and real Ionicons. Drag into Figma for editable layers. Regenerate with `python3 docs/design/app_screens_svg.py`.
- **All buttons**: shared `Button`, `IconButton`, `Chip`, tab items and menu tiles give a light tap vibration on press (`tapHaptic()` / `PressScale haptic` in `src/components/Motion.tsx`; no-op on web).

## 0.8.3 — Forgot password, notifications, writing logo, PK battle banner

- Sign in now has "Forgot password?" → `src/app/(auth)/forgot-password.tsx`: email a reset code (Clerk `reset_password_email_code`), then enter the code and a new password; signs the user in on success. Accounts with 2FA are told to finish on the web app, the same as sign-in.
- Notifications (Messages → Notifications) match the design: "Mark all read", unread items highlighted as cards, short times ("2m", "Yesterday", "12 Sep"). The Home bell now opens this tab directly (`/messages?tab=notifications`) instead of Chats.
- Loading screen: the Z logo is now drawn in code (`src/components/LaunchScreen.tsx`, geometry measured from `assets/logo.png`) and written on stroke by stroke — top bar, diagonal, bottom bar, then the dot — followed by "zynalive" revealed left to right and the tagline fading in. No hand or pen is shown. Respects Reduce Motion. The loading screen's minimum time rose from 1.2s to 2.3s so the writing can finish.
- Home feed shows a "PK Battle Night" card linking to the most-watched live room that's in a battle, so battles can be found from Home.
- EAS Update config (`runtimeVersion`, `updates.url`, build-profile channels) is in `app.json` / `eas.json`; the `expo-updates` package itself still needs installing before over-the-air updates work.

## 0.8.2 — Menu kit

- **Eight menu styles** as reusable components in `src/components/Menus.tsx`, all taking the same `MenuItem` shape: Grid (`MenuGrid`), Side menu (`SideMenu`, `SideMenuButton`), Tab bar (`TabBar`, `TabBarItem`, `TabBarCenterButton`, `useTabBarStyle`), FAB speed dial (`FabMenu`), action Sheet (`ActionSheet`), Three dots (`OverflowMenu`), Rectangular rail (`NavRail`) and Rudder (`RudderBar`).
- **Main navigation is now a classic tab bar**: edge to edge with a rounded top, icon over label, the active tab in the primary color, and a raised center **+** for Go live. It replaces the floating pill bar.
- Used in the app: a side menu on Home (Videos, Events, Rankings, Wallet, Settings, Help), a ⋮ menu in the video player header (Share, Remove), and a FAB on the Videos feed for hosts (Upload video, Go live, Events).
- Settings → Menu styles previews all eight. Menu labels are translated into English, Urdu, Hindi and Bengali.
- Design boards: `docs/design/menu-kit-{dark,light}.svg` (+ PNG previews), generated from the theme tokens and real Ionicons by `docs/design/menu_kit_svg.py`. The SVGs drop into Figma as named, editable layers and open in Photoshop/Illustrator.

## 0.8.1 — Live database brought in line with the repo

- The live Supabase project only had an old MVP script: three tables (`users` with password hashes, `rooms`, `chat_messages`) in `public` with RLS disabled — the Security Advisor's 3 errors. Its demo rows (demo_host, demo_viewer, one demo room) were removed with them (`20260923000000_drop_mvp_placeholder.sql`), then all repo migrations were applied. RLS is on for every table; the advisor shows 0 errors.
- Schema verified identical to a database built from the repo (functions, columns, constraints, policies, triggers, indexes, grants); migration history matches the file versions, so `supabase db push` works from here.
- Fix: `review_host_application()` was executable by signed-out callers (it rejected them inside, but shouldn't be reachable) — revoked, with a must-pass check that anon can call no public function except `my_region()`.

## 0.8.0 — Core architecture complete: upload + HDR pipeline, subtitles, localization, regions, events

- **Upload + HDR pipeline.** Hosts upload videos (Videos → My videos); the media worker probes them, detects HDR (PQ → HDR10, ARIB STD-B67 → HLG, else SDR), and encodes a ladder: 4K HDR and 1080p HDR (HEVC Main10 with HDR10 metadata) plus an always-present SDR fallback (tone-mapped H.264 1080/720/480/360), packaged as fMP4 HLS with a `VIDEO-RANGE` master playlist for adaptive bitrate. Live streams can be recorded (LiveKit egress, `media.record_live`) and replayed through the same pipeline. New tables `media_assets`, `media_renditions`, `media_views`; buckets `uploads` (private) and `media` (public); worker queue `media_process` (`WORKER_QUEUES`, `Dockerfile.media`). App: Videos feed, upload screen with realtime status, HLS player (expo-video).
- **🤖 Subtitles.** Videos with audio get captions: Whisper transcription, Claude translation into English, Urdu, Hindi and Bengali, WebVTT + HLS subtitle tracks in the master playlist; the player's captions picker defaults to the viewer's language. `media_subtitles`, `media_assets.subtitle_status`.
- **Localization layer.** `src/lib/i18n` with typed English/Urdu/Hindi/Bengali catalogs; language = saved choice → device → region default → English, mirrored to `profiles.language`; Urdu is RTL (`supportsRTL`). Settings → Language. Tabs, screen states, profile menu, error copy, videos and events are translated; other screens fall back to English until migrated.
- **Regional variants.** `regions` (PK, IN, BD, Global active; Indonesia, Malaysia, Türkiye, Gulf, Philippines, Nepal ready to switch on) with currency, languages, timezone and feature switches. Regional coin pricing (INR/BDT/USD packages added); the region comes from the frozen sign-up country and `internal_create_payment()` refuses another region's package (must-pass). Gift catalog items can be limited to regions.
- **Engagement events.** Gifting races (qualifying gifts, per region) and PK battle leagues (win 3, tie 1) with live leaderboards, rewards and automatic finalization + winner notifications. Owner command center → Events. Home shows the live event. Scores are kept by triggers; `send_gift()` is untouched.
- **NestJS/Prisma mirror** of all of the above (`apps/api`: regions, media, events modules; Prisma models incl. `AuditLog`), with Jest tests.
- Fixes: agent test fixtures set a cover before going live (required since 0.7.1); `package-lock.json` regenerated for the workspaces so `npm ci` works; USD prices keep their cents.

## 0.7.4 — PK battles

- Two live hosts can battle head-to-head: a "Battle" button on the host's own live screen invites another live host; the challenged host gets a live accept/decline prompt; the challenger can cancel while waiting. Once accepted, both hosts' live video shows split-screen (each still publishing only to their own room) with a VS badge, a live score bar and countdown, visible to every viewer on either side.
- Score is a running tally of gift coins sent to either side while the battle is live, kept in sync by a trigger on `gifts` — `send_gift()` itself is untouched, so the money path doesn't change.
- `pk_battles`, `rooms.current_battle_id`, `invite_pk_battle()`, `respond_pk_battle()`, `end_pk_battle()`; tests in `supabase/tests/70_pk_battles.sql`.
- App: `src/components/PkBattle.tsx` (shared state hook + split-stage/score-bar UI), wired into `src/app/host/live.tsx` and `src/app/live/[roomId].tsx`; PK battle notifications route to the host's live screen.

## 0.7.3 — Country the account was created from

- `profiles.signup_country` (ISO-2): recorded once by `ensure_profile(p_display_name, p_region)` from the edge country header (`cf-ipcountry`) or else the device region; frozen by trigger, cleared on account deletion; clients can't write it.
- Public profile: the "@username · country" line is replaced by the ID and a 📍 location tag showing the sign-up country.

## 0.7.2 — Contributions on host profiles

- Public profile of a host shows a **Contributions** card (overall top 3, overall top 1) that opens a full **Contributions page** (`/contributions/[id]`) with podium + list: top gifters Daily / Weekly / Monthly (calendar periods, Pakistan time) and **Overall** since the host joined hosting, with the top 1 highlighted.
- `host_contributions(p_host, p_period)` (authenticated, read-only, public profile fields only); tests in `supabase/tests/50_host_contributions.sql`.

## 0.7.1 — Cover picture required to go live

- `go_live()` raises `cover_required` until the room has a cover. Covers are uploaded to the public `covers` storage bucket under `<user id>/` (storage policies: hosts write only their own folder; JPEG/PNG/WebP, 5 MB) and attached with `set_room_cover(p_path)`, which checks the folder, file type and that the object exists, then builds the URL from `platform_settings.media.covers_base` — clients can't write `rooms.cover_url` or point it elsewhere.
- Go live screen: required cover tile (pick → crop 3:4 → resize 900 px JPEG → upload); the Go live button reads "Add a cover to go live" until one is set.
- Set `media.covers_base` per environment: `https://<project>.supabase.co/storage/v1/object/public/covers`.

## 0.7.0 — Figma redesign + motion

- Figma file "Zynalive — App redesign" (design system, 30 mobile screens, 2 web dashboards, animated prototype) is the design reference.
- New motion primitives in `src/components/Motion.tsx`: `Pop`, `Pulse`, `Ripple`, `PressScale`, `SlideIn`, `GrowBar`, `stagger()` — all respect Reduce Motion.
- Buttons, icon buttons, chips, list rows and cards spring on press; LIVE badges have a pulsing dot; the Go live tab has a ripple.
- Staggered entrances: home live grid, Party rooms, Messages, Profile sections, Hosting, wallet packages, gift tiles; rankings podium rises with growing pillars.
- Gift toasts slide in with a popping ×count; the verification result check and Host badge pop; agency code shows as 4 digit tiles that pop in.
- Wallet and Earnings heroes use the Figma gold / violet gradients; Profile stats sit in one card.
- Home bell: pulsing count of followed hosts who are live; tapping opens "Following · live now" — people you follow who are live get a spinning ring with outward ripples and a pulsing LIVE tag; a host who just went live pops in (realtime).

## 0.6.2 — Hosts approved automatically

- A host who passes Didit (ID approved, face match approved, 18+) is **approved instantly** — Host badge and go-live unlocked on the result screen. Typed CNIC/name differences are kept as notes instead of sending the application to manual review. Only undecided Didit results or an unreadable age still go to Owner command center → Host applications.

## 0.6.1 — Permanent agency codes & Agency owner tag

- Each agency owner gets **one** agency with a **one-time, permanent** 4-digit code: codes are issued on creation and can never change (trigger `agencies_code_permanent`); `regenerate_agency_code` and the "New code" buttons are removed; one agency per owner (`agencies_one_per_owner`).
- New gold **Agency owner** tag, separate from the red **Host** tag; someone who is both shows both (profile, public profile, room cards, live room, Party).

## 0.6.0 — Agency portal & 4-digit agency codes

- Agency codes are now random 4-digit numbers (e.g. `4821`); old `AG-XXXXXX` codes are reissued. The verification form takes 4 digits only.
- New **Agency portal** (Profile → Agency portal, for agency staff): agency code with Share / New code, stats (hosts, verified, live now, in review, host earnings), hosts list and host applications that used the code.
- Owner command center → **Agencies**: create an agency from the manager's 8-digit user ID, see every code, issue new codes.
- Migration `…130000_agency_portal.sql`; `host-application` checks the 4-digit format before calling Didit.

## 0.5.0 — In-app host application

- Hosting → "Continue verification" opens a form: name, phone, CNIC number, CNIC front/back photos, face photo with CNIC, agency code (required).
- `host-application` edge function checks the photos with Didit's ID verification and face match, compares the typed CNIC/name with the card and decides approved / in review / declined. Photos are never stored.
- Hosting → "What you need" and "Tips" rewritten for the CNIC form, including the agency code requirement; the "Your privacy" card was removed from Hosting (the form keeps its privacy note); the Hosting action button is pinned full-width at the bottom.
- Owner command center: new Host applications queue for the ones needing a person.

## 0.4.7 — One ID per person

- A host's Host ID is now the same 8-digit number as their user ID (existing hosts updated). The separate HOST-xxxxxxxx format is gone.

## 0.4.6 — 8-digit IDs

- User IDs are now random 8-digit numbers; every existing account was issued a new one.

## 0.4.5 — Hosting instructions

- New Hosting screen (Me → Verification for hosting): requirements, the 4 steps (become a host → Didit ID + selfie → review → Host badge) with live progress, a context-aware button, Didit walkthrough, tips and privacy note.

## 0.4.4 — Store readiness

- In-app account deletion (Me → Delete account) via the `delete-account` edge function; Clerk deletions go through the same cleanup.
- Public `/privacy` (draft — fill in placeholders) and `/account-deletion` pages for the store listings.
- Android: removed storage and draw-over-apps permissions the app doesn't use.

## 0.4.3 — Host badge

- Passing Didit verification marks the user verified and unlocks a red Host badge, shown on Me, profiles, room cards, Party and the live room. Unverified hosts see "Verification pending".

## 0.4.2 — User IDs

- Every account gets a random, unique 11-digit ID at sign-up (existing accounts backfilled). Shown on Me and profiles; searchable in Party.

## 0.4.1 — Launch flow

- Zynalive logo (red tile, white Z, gold live dot) for the app icon, Android adaptive icon, favicon and native splash.
- Startup: native logo splash → animated loading page (while fonts and the Clerk session load) → animated welcome screen
  with Create account / Sign in / Google → sign-up or sign-in. Animations respect Reduce Motion.

## 0.4.0 — Canvas restyle

- New visual identity from the Zynalive design canvas: red live accent, gold coins, violet earnings;
  Bricolage Grotesque display + DM Sans body (bundled via `@expo-google-fonts`).
- Tabs are now Home · Party · Go live (raised centre button) · Messages · Me.
- Home: Following / Popular / Nearby / New feeds and category chips. Party: search rooms, people and Host IDs.
  Rankings moved to its own screen with a podium.
- Restyled sign-in, go-live camera setup, live room controls, gift sheet and banners, wallet (select a package, then buy) and Me.

## 0.3.0 — Host verification

- Didit identity verification for hosts (ID + liveness + face match); required to go live and to withdraw (configurable).
- `didit-session` / `didit-webhook` edge functions; tests for the database rules and webhook signatures.

## 0.2.0 — Zynalive foundation

- Replaced the Streamly VOD prototype with the Zynalive live-streaming app
  (Home · Discover · Create · Messages · Profile) on Expo SDK 57.
- Postgres schema for identity/RBAC, agencies, hosts, rooms, social, economy,
  moderation and AI, with RLS, column grants and security-definer RPCs.
- Must-pass tests: self-promotion, agency isolation, fabricated payments,
  duplicate webhooks, duplicate/concurrent gifts, refunds/chargebacks, withdrawals, AI boundary.
- Edge functions: livekit-token, livekit-webhook, coins-checkout, stripe-webhook, clerk-webhook.
- LangGraph background agents: AI CEO (Finance/Economy/Streaming in parallel),
  moderation, fraud, support, creator assist, translation, recommendations.

## 0.1.0

- Streamly: VOD streaming prototype on the $20/mo stack.
