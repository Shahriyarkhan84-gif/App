# Full-stack migration plan

Zynalive started on Expo + Supabase (Postgres/RLS/RPCs) + Clerk + LiveKit. The
product direction is now a from-scratch platform on:

- **API**: NestJS + Prisma + PostgreSQL + Redis + Socket.IO
- **Streaming**: Amazon IVS (RTMP ingest / HLS playback) for one-way live,
  WebRTC for interactive multi-guest sessions
- **Web**: Next.js (viewer web app, creator dashboard, admin dashboard)
- **Mobile**: stays Expo/React Native, repointed at the new API instead of
  Supabase
- **Auth**: custom JWT issued by the API (email + phone OTP, Google, Apple,
  2FA) — Clerk is retired. **Note, 17 Dec 2026:** this whole plan (NestJS/Prisma/Next.js/AWS) predates
  the owner's 11 Dec decision to move the backend to Cloudflare D1/Workers instead
  (`docs/CLOUDFLARE_MIGRATION.md`), and was never deployed. The owner's separate 17 Dec decision to
  retire Clerk is being done against Supabase Auth, not this plan's custom JWT API — see
  `docs/SUPABASE_AUTH_MIGRATION.md`. This document is not currently being executed.
- **Infra**: Docker, Kubernetes, CloudFront, S3, CI/CD

This is a ground-up rewrite, not a data migration — there is no production
data to carry over. The existing Supabase schema (`supabase/migrations/`) and
RPCs stay in the repo as the source of truth for *business rules* (gift
splits, RLS-equivalent authorization, financial invariants) while every table
and rule is re-implemented in Prisma + NestJS services. Nothing in
`supabase/` is deleted until its NestJS/Prisma equivalent has passed the
same test cases the SQL suite (`supabase/tests/`) already covers.

## Why phased, not all-at-once

The feature list this migration targets (multi-host live, AI moderation,
subscriptions, clip generation, admin panel, web + mobile + dashboards, full
DevOps) is a multi-month build for a real team. Each phase below is a
complete, independently useful slice, committed and pushed on its own.

## Repo layout (target)

```
apps/
  mobile/   -- existing Expo app (moves here once the API has parity)
  api/      -- NestJS backend
  web/      -- Next.js viewer/creator/admin web app
packages/
  database/ -- Prisma schema + generated client, shared by api (and web via tRPC/REST types)
supabase/   -- kept as the reference implementation until retired per-domain
```

The Expo app stays at the repo root for now (moving it is a large, disruptive
change of its own — CI, EAS config, and every relative import would need to
move in lockstep). It moves into `apps/mobile` in the phase that repoints it
at the new API.

## Phases

### Phase 1 — Foundation (this change)
- Prisma schema translating the core Supabase tables (identity, agencies,
  hosts, rooms, streams, social graph, wallets, gifts, payments, withdrawals).
- NestJS skeleton: Prisma integration, JWT auth module (email/password +
  Google/Apple stubs), Users module, Streams module (list live rooms, go
  live, end stream) as real, working vertical slices.
- Next.js skeleton: home feed page reading from the new API.
- `docker-compose.yml` for local Postgres + Redis + API + web.

### Phase 2 — Auth & identity parity
- Full JWT auth (refresh tokens, phone OTP via an SMS provider, 2FA).
- Role/permission guards equivalent to `current_app_role()` /
  `is_platform_admin()`.
- Profile CRUD, follow graph, blocks.

### Phase 3 — Streaming core
- Amazon IVS channel provisioning per host (replaces LiveKit room-per-host).
- Go-live / end-stream lifecycle, viewer counts, stream summaries.
- WebRTC guest/multi-host layer for PK-battle-equivalent and multi-guest
  rooms (IVS handles one-way broadcast; guests need a separate interactive
  path, same as the current LiveKit-based PK battles).

### Phase 4 — Chat & realtime
- Socket.IO gateway for room chat, DMs, notifications (replaces Supabase
  Realtime).
- Redis pub/sub for horizontal scale-out across API instances.

### Phase 5 — Economy
- Wallet, coin packages, Stripe + Apple/Google IAP webhooks, gift engine with
  the same host/stream/owner split invariants as `20260924020000_economy.sql`,
  creator earnings, withdrawals. Every financial rule gets a Jest test
  mirroring its `supabase/tests/10_must_pass.sql` case before the SQL
  equivalent is retired.

### Phase 6 — AI moderation & discovery
- Chat/content moderation pipeline, recommendation engine, search.

### Phase 7 — Dashboards & admin
- Creator dashboard (Next.js): analytics, earnings, scheduled events, clips.
- Admin dashboard (Next.js): user/creator/report/gift/revenue management.

### Phase 8 — Mobile repoint + infra

Unlike Phases 1–7, which only ever added new, isolated files, this phase
edits the live, shipped Expo app — the one thing in this repo real users
depend on today. It's sequenced screen-by-screen, not as one cutover:

1. **Foundation (additive, done)** — `src/lib/api-client.ts`: token
   storage (`expo-secure-store`), authenticated `apiFetch()` with
   auto-refresh-on-401. Nothing imports it yet.
2. **Auth + data screens move together, not separately (revised after
   inspecting the code — see Status).** `src/lib/supabase.tsx` authenticates
   *every* Supabase query app-wide with the Clerk session's JWT
   (`accessToken: async () => (await getToken()) ?? null`) — Postgres RLS
   reads the Clerk user id straight from that JWT. A user can't be
   "signed in" via the new API while every data screen still needs a live
   Clerk session underneath it; auth and Supabase-dependent screens are one
   coupled system today, not two. So the real order is:
   1. Build the parallel session layer (`src/lib/auth-api.ts` +
      `src/lib/zyna-auth.tsx`) — additive, done, not wired into
      `_layout.tsx` or any gated route yet.
   2. Build the API-backed equivalents of the Supabase-dependent hooks the
      screens actually use (`useProfile`, room/feed reads, ...) *before*
      touching a single screen — this is the real bulk of the work, not a
      per-screen `fetch` swap. Response field names also need mapping:
      `apps/api` returns Prisma's camelCase (`displayName`, `avatarUrl`),
      the existing `Profile` type (`src/lib/types.ts`) expects the
      snake_case Supabase's RPCs return.
   3. Once enough of those exist, cut sign-in/sign-up and their dependent
      screens over together, behind both systems still present in the tree
      so a broken cutover is a revert, not a rewrite.
3. *(folded into step 2 above)*
4. **Realtime** — add `socket.io-client` (not yet a dependency; deferred
   rather than added unused) and a `src/lib/realtime.ts` wrapper once a
   screen actually needs it (chat first), replacing `useRealtime()`'s
   Supabase Realtime subscriptions.
5. **Streaming** — swap the LiveKit host/viewer components for an IVS HLS
   player (viewers) and an RTMP publish flow (hosts, likely
   `react-native-nodemediaclient` or a custom native module — Amazon IVS
   has no first-party Expo/RN broadcast SDK, unlike LiveKit's). This is
   its own significant sub-effort, not a drop-in swap.
6. **Money screens last** (wallet, gifts, withdrawals, host verification) —
   only after 2–5 are proven, given Phase 5's trust-boundary work.
7. **Repo move + infra** — once every screen is repointed and Supabase/
   Clerk/LiveKit packages are unused, move the app into `apps/mobile` (a
   single mechanical commit at that point, not before — moving it earlier
   just adds churn to every step above), update EAS config and CI, then
   add Kubernetes manifests and CloudFront/S3 for media.

Steps 2–6 each touch a live screen and deserve their own review/testing
pass, not a single sweeping diff — see the Status section for what's
actually been done vs. planned.

## Status

- **Phase 1 — done.** Prisma schema, NestJS skeleton, Next.js skeleton,
  docker-compose.
- **Phase 2 — done.** Full JWT auth: register/login, refresh-token rotation
  with hashed storage, logout/revocation; phone OTP sign-in behind a
  pluggable `SmsProvider` (console-log stub); Google and Apple ID-token
  verification via `google-auth-library` / `apple-signin-auth`; TOTP 2FA
  (`otplib`) with setup/enable/disable and a login-challenge step; a
  `RolesGuard` + `@Roles()` decorator mirroring
  `is_platform_admin()`/`current_app_role()`, applied to an admin-only user
  listing; profile CRUD and the follow/block graph (blocking severs follows
  both ways, matching the RPC behavior).
- **Phase 3 (streaming core) — done.** `HostsModule.becomeHost()` provisions
  one standing Amazon IVS channel per host via `IvsService`
  (`@aws-sdk/client-ivs`) and stores its ARN/playback URL/ingest endpoint on
  `Room`; `goLive()`/`endStream()` flip status against that channel;
  `GET /streams/credentials` fetches a fresh stream-key value from IVS on
  demand (never persisted in plaintext). `BattlesModule` translates
  `invite_pk_battle`/`respond_pk_battle`/`end_pk_battle` from
  `20260924200000_pk_battles.sql` 1:1, including the notify-both-hosts and
  clear-`currentBattleId` behavior; `applyGiftScore()` is wired and ready but
  unused until the gift-send flow lands in Phase 5.
- **Phase 4 (chat & realtime) — done.** `RealtimeGateway` (Socket.IO):
  JWT-authenticated handshake, every client auto-joins `user:<id>`, explicit
  `room:join`/`room:leave` for room channels, `chat:send`/`dm:send` persist
  via `ChatService` then broadcast. `RedisIoAdapter`
  (`@socket.io/redis-adapter` + `ioredis`) fans events out across API
  instances when `REDIS_URL` is set. `ChatModule` adds REST history
  (`GET /chat/rooms/:roomId/messages`, `GET /chat/dms/:userId`) for initial
  load. `BattlesService.notify()` now pushes `notification:new` over the
  gateway instead of only inserting a row, and `respond()`/`end()` emit
  `battle:started` (carrying each side's *opponent* IVS playback URL) and
  `battle:ended` — this closes the "cross-room viewing" item deferred from
  Phase 3: since IVS playback is plain HLS, dual-viewing needs no WebRTC,
  just telling each client the other room's URL. True guest co-hosting
  (someone who isn't a host *publishing* into a room) is a distinct,
  not-yet-built capability that would need real WebRTC/SFU infra — it's out
  of scope for PK battles.
- Verified for real this time, not just visually: `apps/api` +
  `packages/database` were `npm install`ed and `npx tsc --noEmit` run
  against the actual installed deps in an isolated scratch copy (so the
  real Expo app's `node_modules` was never touched) — 0 errors after
  dropping `declaration: true` from `apps/api/tsconfig.json` (unnecessary
  for an application, and it was the source of a handful of TS2742 errors).
- **Phase 5 (economy) — done.** `WalletsService` holds the two shared
  money-primitives everything else builds on: `lockWallet()` (row-locks via
  raw `SELECT ... FOR UPDATE`, then re-reads through the typed API — Prisma
  has no native row-lock method) and `applyCoinDelta()` (ledgered balance
  change). `GiftsService.sendGift()` is a close translation of
  `send_gift()`: same order of operations (lock → idempotency check that
  short-circuits *before* any other validation → status/frozen/room/ban/
  catalog checks → split → charge → earnings/ledger/stream totals →
  `BattlesService.applyGiftScore()`). `PaymentsService` covers
  `internal_create_payment`/`internal_credit_payment`/
  `internal_refund_payment`/`internal_dispute_payment`/`request_refund`/
  `review_refund`; `StripeWebhookController` verifies the signature against
  the raw body (`rawBody: true` in `main.ts`) and uses
  `ProcessedWebhookEvent` for replay protection. `EarningsService` covers
  `request_withdrawal`/`review_withdrawal`/`mark_withdrawal_paid`. Added a
  minimal `ModerationAction` model (just `account_review` flagging) since
  the chargeback/refund-shortfall path needs it — the full action ladder is
  still Phase 6.
  **Not ported:** Apple/Google IAP webhooks (Stripe only so far) and
  `private.audit()` call sites (no `AuditLog` model yet — real gap, not
  fabricated as done).
  **Verified for real:** the same isolated-scratch-copy method as Phase
  4 — `npm install` + `tsc --noEmit`, 0 errors, plus `npx jest` actually
  run and passing (5/5) against a hand-built fake Prisma transaction that
  asserts the exact call sequence: split math sums to the charged total,
  insufficient-balance/self-gift/banned-from-room rejections, and an
  idempotent replay that never touches the wallet a second time. This is a
  unit-level mirror of `supabase/tests/10_must_pass.sql`'s gift-split and
  duplicate-gift cases — there is no live Postgres in this environment to
  run the real integration-level SQL suite equivalent against.
- **Phase 6 (AI moderation & discovery) — done.** Translated from
  `20260924030000_moderation_ai.sql`:
  - `ModerationService`: `applyModerationAction()` (admin), the shared
    `applyModeration()` every path funnels through (protected-account check
    for staff, temp/permanent ban → user status + force the room offline,
    report → `actioned`, realtime notification), `internalAiModeration()`
    (low-impact only: warning/content_removal), `reviewAiAction()`,
    `internalExecuteAiAction()` (executes an *approved* proposal — AI never
    acts directly), `proposeAiAction()`. `internal*` routes sit behind a new
    `InternalAuthGuard` (shared-secret header) standing in for Postgres's
    `service_role`, since a plain NestJS app has no equivalent concept —
    the AI worker (`agents/`) will need this secret once it's repointed at
    this API.
  - `AiJobsService.enqueue()`: the Postgres-backed job queue the LangGraph
    worker already consumes, with the same dedupe-key-as-idempotency
    behavior as `on conflict (dedupe_key) do nothing` (via catching the
    unique-constraint error, not a racy read-then-write).
  - `ReportsModule`: `report_content()` (rate-limited, resolves the target
    user per type, enqueues `moderate_report`), `dismiss_report()`, admin
    listing.
  - **Real gap fixed, not just ported:** Phase 4's `ChatService` shipped
    without send_chat_message()'s anti-spam (5 msgs/10s), duplicate-message,
    word-filter (mask/block), or any-active-ban (not just mute) checks, or
    the `moderate_message` AI job enqueue. All of that is now in place —
    this was a real correctness hole in production chat, caught while
    working through the SQL file phase-by-phase rather than trusting the
    earlier pass was complete.
  - `RankingsModule.getRankings()`: raw SQL (window functions + grouped
    aggregation don't fit Prisma's query builder), one query per kind
    (gifter/creator/country/live), translated statement-for-statement.
  - `RecommendationsModule`/`SupportModule`: read/write surface for
    `user_recommendations` and `support_tickets` — the actual scoring and
    AI replies are computed by the worker via the job queue, not by this API.
  - **Verified for real:** same isolated-scratch-copy method — `tsc --noEmit`
    against the real dependencies (0 errors; this caught and fixed a real
    bug, an untyped `Record<string, unknown>` passed where Prisma's
    `InputJsonValue` was required) and `npx jest` re-run to confirm Phase
    5's gift tests still pass unchanged.
- **Phase 7 (dashboards & admin) — creator + admin done, no clips/scheduled
  events yet.** Three small backend additions the dashboards needed and
  didn't have: `GET /streams/me` (a host's own room), `GET
  /moderation/ai-actions` (list, for the review queue), `GET /withdrawals`
  (list, for the payout queue).
  - `apps/web` gained client-side JWT auth (`AuthProvider`, `useAuth()`,
    token in `localStorage` — explicitly noted as an MVP shortcut; a real
    deployment should move to httpOnly cookies + server-side refresh), a
    `/login` page, and `RequireAuth`/`adminOnly` route guards.
  - `/creator`: wallet balance, earnings, own room/live status, a
    withdrawal-request form.
  - `/admin`: open reports (dismiss), AI proposals awaiting review
    (approve/reject — the same "AI proposes, owner approves" boundary from
    Phase 6, now with a UI), pending withdrawals (approve/reject).
  - Not built: creator analytics/clips/scheduled-events, and the rest of
    the admin surface (user management beyond the existing `GET /users`,
    revenue reports, feature flags) — explicitly deferred, not silently
    dropped.
  - **Verified for real, and it caught two real bugs an isolated `tsc`
    check on the API alone wouldn't have:** `apps/web` was `npm install`ed
    and **actually built** (`next build`) in an isolated scratch copy. That
    caught (1) `next.config.ts` isn't supported on Next 14.2 — needed
    `next.config.mjs` instead, and (2) the home page's `fetchLiveRooms()`
    let a network exception (API unreachable) crash the whole page instead
    of degrading to an empty feed, which `next build`'s static prerendering
    surfaced immediately. Both are fixed in the committed files, not just
    in the scratch copy. `next lint` (added `eslint`/`eslint-config-next`,
    which weren't there before) also ran clean. The API side was re-verified
    the same way as every other phase (`tsc --noEmit` + `npx jest` against
    real dependencies).
- **Phase 8 (mobile repoint + infra) — session-layer foundation done, no
  screen touched yet.**
  - `src/lib/api-client.ts`: `expo-secure-store` token storage,
    `apiFetch()` with auto-refresh-on-401 (mirrors `@supabase/supabase-js`'s
    own retry-on-401 behavior), errors thrown with the same string codes
    the SQL/RPC errors used so `friendlyError()` keeps working unchanged.
  - `src/lib/auth-api.ts`: pure wrappers for register/login/OTP/Google/
    Apple/2FA against `apps/api`'s `/auth/*`.
  - `src/lib/zyna-auth.tsx`: `ZynaAuthProvider`/`useZynaAuth()` — named
    `Zyna*` specifically to not collide with `@clerk/clerk-expo`'s own
    `useAuth()` while both exist in the tree. **Not** added to
    `src/app/_layout.tsx` and no screen imports it yet — see the phase
    plan above for why (it's coupled to the Supabase data layer, not a
    standalone swap).
  - **Real discovery that reshaped the plan, not just an implementation
    detail:** inspecting `src/lib/supabase.tsx` before touching any auth
    screen showed the Clerk session JWT authenticates every single
    Supabase query app-wide (`accessToken: async () => (await getToken())`)
    — Postgres RLS reads the Clerk user id from it directly. The original
    plan's steps 2 ("auth") and 3 ("read-only data screens") were written
    as if separable; they're not — a signed-in user needs the new API for
    both auth *and* every data read simultaneously, or neither. Revised
    into a single combined step in the plan above rather than silently
    building toward a two-step plan that can't actually ship.
  - Caught a real bug in the new session code itself, same class the
    codebase already hit once in `PkBattle.tsx`: the initial
    `useEffect(() => void reload(), [])` called `setState` synchronously
    from the effect body (`react-hooks/set-state-in-effect`, real ESLint
    failure, not hypothetical). Fixed with the same deferred-`setTimeout`
    pattern `ProfileProvider` already uses, for consistency.
  - **Verified for real** against the app's actual, already-installed
    `node_modules` (no scratch copy needed — these files live inside the
    already-`npm install`ed Expo project): `npx tsc --noEmit` and
    `npx expo lint` both clean.
  - Added `EXPO_PUBLIC_API_URL` to `.env.example`/`env.ts`, not yet in
    `missingRequiredEnv` since nothing requires it yet.
  - `src/lib/api-profile.tsx`: `ApiProfileProvider`/`useApiProfile()`, the
    API-backed equivalent of `useProfile()` — same shape (`profile`,
    `host`, `isHost`, `isPlatformAdmin`, `reload()`) so the eventual screen
    cutover is close to a drop-in swap of the import, not a rewrite of
    every call site. **Known gap, not fabricated:** `apps/api`'s `Host`
    model has no `verification_status` — Didit identity verification
    (`20260924060000_host_verification.sql` /
    `20260924120000_host_applications.sql`) was never translated in
    Phases 1–7, so `isHost` here means "has a host row", not "passed
    verification"; screens that gate on verification status can't move
    until that's built.
  - `src/lib/api-rooms.ts`: `fetchApiHomeFeed()`, the equivalent of the
    Home feed's three-way Supabase query (live rooms + following +
    recommendations). Normalizes `apps/api`'s camelCase response into the
    existing `Room` type so `RoomCard`/`FeaturedHost`/etc. need zero
    changes at cutover — same trick `normalizeRoom()` already does for
    Supabase's raw shape. Needed one small, well-scoped backend addition:
    `GET /users/me/following` didn't exist (follow/unfollow existed,
    listing who you follow didn't).
  - **A real, serious security bug found and fixed while building this,
    not a hypothetical:** writing the normalizer meant reading exactly
    what `GET /streams/live` returns over the wire, which showed
    `StreamsService.listLive()` used `include: { host: { include: { user:
    true } } }` — Prisma's bare `include: { user: true }` pulls *every*
    column by default. On a **public, unauthenticated** endpoint, that
    meant every live host's `passwordHash`, `refreshTokenHash`,
    `twoFactorSecret`, `email`, `phone`, `googleSub` and `appleSub` were
    being serialized into the JSON response for anyone to read. The same
    bug existed in `RecommendationsService.forUser()`. Worse, on inspecting
    `UsersService`, `GET /users/:id` — also public, no guard — had the
    identical bug returning *any* user's full row by id, and `GET
    /users/me` sent the caller's own password hash back to their own
    device. Fixed all three: `StreamsService.listLive()` and
    `RecommendationsService.forUser()` now use an explicit `select`
    whitelist on the host relation; `UsersService.findById()` was split
    into `findSelf()` (own profile: wallet/email/phone, still never
    credentials) and `findPublicProfile()` (public: no email/phone/wallet
    either). Added `users.service.spec.ts` as a regression test — it
    asserts the Prisma call uses `select`, not `include`, and that the
    select object excludes every credential field, so this exact class of
    bug fails a test if it comes back. This is the kind of thing "AI
    proposes, owner approves" and the trust-boundary rules in AGENTS.md
    exist for — caught here because building a real client against the
    real response shape surfaces bugs that reading the service code in
    isolation didn't.
  - Not started: API-backed replacements for the rest of the
    Supabase-dependent hooks (rankings, wallet, chat, ...) — each screen's
    own data shape, genuinely the bulk of this step and sized like its
    own multi-session effort, not something to rush through uncommitted.
    The actual screen cutover, realtime, streaming, money screens, and
    the repo move are all still downstream of that.
- Nothing has still been `npm install`ed in the repo itself — do that
  before running `apps/api`/`apps/web` locally. IVS calls need
  `AWS_REGION`/credentials configured, Stripe needs
  `STRIPE_SECRET_KEY`/`STRIPE_WEBHOOK_SECRET`, and the AI worker needs
  `INTERNAL_API_SECRET` (see `apps/api/.env.example`).

### Core architecture additions (0.8.0)

Regions, media (upload + HDR pipeline, subtitles) and events were built on
both stacks at once. In `apps/api`: `RegionsModule` (sign-up country recorded
on every account-creation path, regional pricing in `PaymentsService`),
`MediaModule` (presigned S3 uploads, internal worker callbacks, IVS
recording-end registration), `EventsModule` (scoring runs inside
`GiftsService.sendGift` and `BattlesService.end`, whose transaction is now
status-guarded), and an `AuditLog` model (closing the audit gap noted
above). **Verified for real:** `tsc --noEmit`, 27 Jest tests, `prisma db push`
against Postgres 16, and the built API booted against that database with the
regions/pricing/media/events flows exercised over HTTP (31 checks). **Not
ported:** the media worker still reads/writes Supabase; repointing it to the
`/internal/media/*` endpoints is part of Phase 8.


## Target hosting plan (owner diagram, 19 Nov 2026)

The owner's target:
Internet → Cloudflare CDN → AWS Application Load Balancer → 3 × Next.js app servers → GraphQL API → Redis (sessions/cache) + PostgreSQL (Supabase) + Amazon IVS (live streaming).

### Where we are (19 Nov 2026)

- **Live today:**
  - the Expo app (phone + Vercel web) talks straight to Supabase (REST/RPC/Realtime), with Clerk sign-in and LiveKit for every live, guest seat and PK;
  - real data: 56 accounts, 37 lives, 6 payments, 2 wallets holding diamonds.

  So the earlier "no production data to carry over" no longer holds: step 6 below is a real data move.
- **Built but not deployed:**
  - `apps/api` (NestJS, REST + Socket.IO, Redis only for the Socket.IO adapter, IVS channel set-up);
  - `apps/web` (Next.js);
  - both have Dockerfiles;
  - no GraphQL, no Redis cache or sessions, nothing hosted on AWS.

### Steps

Each step is shipped and checked on its own. Prices are **not** estimated here: get them from the AWS pricing calculator, the Cloudflare plans page and the IVS pricing page for the chosen region before approving a step. The cost lines name what is billed.

| # | Step | What it takes | Billed for | Risk | Owner decision |
|---|---|---|---|---|---|
| 1 | **Cloudflare in front of zynalive.com** | Move DNS to Cloudflare. Keep the site on Vercel. Check Vercel's guidance on proxying first: it recommends DNS-only in some set-ups. | Cloudflare plan (a free tier exists) | Low. A DNS mistake can take the site down for minutes to hours. The phone app doesn't depend on the site except for /pay and /download. | Cloudflare account, who owns the domain registrar login |
| 2 | **AWS account and region** | Pick the region closest to most users, and check that Amazon IVS is offered there. Set billing alerts and an IAM user for CI. | Nothing until resources run | None | AWS account + payment card, region |
| 3 | **Redis for the API** | Managed Redis (ElastiCache, or Upstash to start smaller). Use it for refresh-token sessions, rate limits and short caches (gift catalog, rankings, live list), plus the existing Socket.IO adapter. | Redis node or requests | Low (the API isn't live yet) | Provider |
| 4 | **GraphQL API** | Add `@nestjs/graphql` to `apps/api` over the existing services and guards, with the same auth and the same money rules (wallet, gift and payout logic stays in the services, never in resolvers). Add query depth and cost limits. Keep REST during the move. | — (code) | Medium: a new surface to secure | — |
| 5 | **Next.js app servers on AWS** | Docker images to ECS Fargate (simpler than Kubernetes at this size). An Application Load Balancer runs 3 Next.js tasks plus the API tasks in 2+ availability zones. GitHub Actions deploys. Cloudflare points to the load balancer. | Load balancer (hourly + usage), each running task, data transfer, logs | Medium: new hosting to watch. The current Vercel site stays until the new one is proven. | Approve the monthly running cost |
| 6 | **Database: Supabase Postgres for the new API** | Point Prisma at Supabase Postgres (its own schema, so today's tables stay untouched). Write and dry-run a script that copies the 56 accounts, follows, history and payments. Copy wallet balances **exactly**, checked with a before/after total that must match to the diamond. | Larger Supabase compute if needed | **High: money and accounts.** Run it on a copy first, then freeze writes during the real copy. | Approve the copy, and the moment balances move |
| 7 | **Sign-in move (Clerk → API accounts)** | Link each Clerk user to an API account by verified email or phone. Users may have to sign in once more. | — | High: people locked out if the linking is wrong. Keep Clerk working until done. | Approve the date |
| 8 | **Phone app moves to the new API** | Phase 8 above, screen by screen. Money screens go last. Each step ships in its own build, with a way back. | EAS/APK builds | High: touches every screen | Approve each build |
| 9 | **Amazon IVS for lives** | Viewers watch through an HLS player. Hosts broadcast through a native module, because IVS has no ready-made Expo SDK (needs a new APK). Guest seats and PK battles need IVS real-time stages or LiveKit kept for them. Recordings go to S3. | IVS per hour of broadcast and per hour watched, S3 storage | **High: the core feature.** Run IVS next to LiveKit on a few test lives before switching. | Approve the switch and the per-hour cost |
| 10 | **Retire the old stack** | After 30 days with no rollback: switch Supabase REST/Realtime off for the app, remove the Clerk and LiveKit packages, and keep a final database backup. | Savings: Clerk, LiveKit, Vercel | Low if 1–9 held | Approve the shut-down |

### Order and stopping points

- **Step 1 can be done now**, on its own.
- **Steps 2–5** build the new stack next to the live app, so users see nothing.
- **Steps 6–9** are where users are affected. Do them only when there's a reason: traffic the current set-up can't carry, LiveKit bills higher than IVS would be, or a feature the current set-up can't do.
- Every step has a way back until step 10.
