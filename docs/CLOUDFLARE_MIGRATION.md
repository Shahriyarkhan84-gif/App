# Moving Zynalive to Cloudflare

Owner decision, 11 Dec 2026: **Clerk for users, Cloudflare Workers for the backend, Cloudflare D1 for the
database, Cloudflare R2 for photos and files.** LiveKit (live video) and Stripe/stores (payments) stay.

**Updated, 17 Dec 2026:** the owner decided to retire Clerk in favor of Supabase Auth for logins — see
`docs/SUPABASE_AUTH_MIGRATION.md`. Everything else on this page (D1, R2, the Worker, the phase order)
is unchanged. The Worker's "verified Clerk token" check below becomes "verified Clerk **or** Supabase
Auth token" once that migration's Phase 3 reaches it — until then, nothing here changes.

The move is done in phases. The app keeps running on the current backend (Supabase) until each part is
built, tested and switched over. Money moves last: D1 has no row locks and no row level security, so
every rule that protects coins, gifts, payments and withdrawals must be rebuilt in Worker code and
pass the same must-pass tests before any real money runs through it.

| Phase | What moves | Status |
|---|---|---|
| 1 | Profiles, follows, blocks, notifications, photo uploads, public catalog (gifts, events, live rooms) | **Live** 11 Dec 2026 at https://zynalive-api.kshahriyar888.workers.dev. Data copied (56 profiles, 72 gifts, 1 follow, 3 rooms). **20 Dec 2026: the animation catalog below is the first endpoint the app actually calls** — everything else in this phase is still unused by the app |
| 2 | Chat (DMs, live chat) and live updates (Durable Objects + WebSockets instead of Supabase Realtime) | Built and tested (2 Jan 2027), not wired into the app yet — see below |
| 3 | Rooms, parties, PK battles, LiveKit tokens and webhooks, hosts and agencies (non-money parts) | Not started |
| 4 | Staff and admin, moderation, reports, AI job queue, scheduled jobs (Cron Triggers) | Not started |
| 5 | Money: wallets, coin purchases (Stripe, Google Play, App Store), gifts, VIP, withdrawals, payouts, ledger | Not started. Last, after full tests |
| 6 | Switch off Supabase | After everything above runs on Cloudflare |

## Pieces on Cloudflare

| Piece | Name | Notes |
|---|---|---|
| D1 database | `zynalive-db` (id `172774f3-99f3-42b6-b05a-16a79bf12120`, Asia-Pacific) | Main database. Schema in `workers/api/migrations/` |
| D1 database | `zynalive-cache` (id `479f666f-f596-478c-ada1-9048ba6846a4`) | Read-only public copy filled every minute by the Supabase function `edge-cache-sync` during the move |
| R2 bucket | `zynalive-media` | Photos, avatars, videos. Public address planned: `media.zynalive.com` |
| R2 bucket | `zynalive-backups` | Private. Nightly encrypted database backups, 30 days |
| Worker | `zynalive-api` (`workers/api`) | Backend API: Hono, Clerk token check, D1, R2 |
| Worker | `zynalive-edge-cache` (`workers/edge-cache`) | Public read-only JSON from `zynalive-cache` |

## Security rules in the Worker

- The user id comes only from a verified Clerk token (signature from Clerk's keys, issuer, expiry, optional authorized party). Never from the request body.
- A user can change only their own profile fields listed in `src/validate.ts`. Role, status, Zynalive ID, verification and official flags are refused.
- Uploads: JPG, PNG or WebP, up to 5 MB, always into the user's own folder in R2.
- Banned or deleted accounts are refused on every signed-in route.
- The Clerk webhook is checked with the Svix signature and a 5-minute time window. Deleting a Clerk user marks the profile deleted; nothing is hard-deleted.
- Errors use the same shape as today: `{ error: { code, message } }`, never internals.

## Phase 1 endpoints (`zynalive-api`)

| Method | Path | Who |
|---|---|---|
| GET | `/health` | Anyone |
| GET | `/v1/public/live`, `/v1/public/gifts`, `/v1/public/events` | Anyone (cached) |
| GET | `/v1/profiles/:zynaliveId` | Anyone (public fields; hidden location stays hidden) |
| GET, PATCH | `/v1/me` | Signed in |
| PUT | `/v1/me/avatar` | Signed in (image body) |
| POST | `/v1/me/photos` | Signed in, up to 9 |
| POST, DELETE | `/v1/follows/:userId`, `/v1/blocks/:userId` | Signed in |
| GET | `/v1/notifications`, POST `/v1/notifications/read` | Signed in |
| GET | `/media/*` | Anyone, until `media.zynalive.com` serves the bucket |
| GET | `/v1/public/animations/:category` | Anyone (cached 30s) — lists clip ids + R2 etags for a category |
| GET | `/media/animations/:category/:id` | Anyone (cached, immutable — the app's URL carries the etag as `?v=`) |
| POST | `/v1/auth/phone/send`, `/v1/auth/phone/verify` | Anyone (phone sign-in; see below) |
| POST | `/webhooks/clerk` | Clerk (Svix signature) |

## Phone sign-in (Twilio Verify, 24 Dec 2026)

`POST /v1/auth/phone/send { phone }` then `POST /v1/auth/phone/verify { phone, code }` → `{ ticket }`,
redeemed in the app with `signIn.create({ strategy: 'ticket' })` — same contract as the existing
Vonage-backed `supabase/functions/phone-otp`. Once the code is approved, the matching Clerk account
is found by phone number (or created for a new number) and a one-minute Clerk sign-in ticket is
returned; the profile lands in D1 (`createProfile`, same as every other Phase 1 account) and its
`phone_number` column is set.

**This switches the SMS vendor from Vonage to Twilio Verify** (owner, 24 Dec 2026 — reverses the 22
Dec Vonage decision for this flow specifically; everything else that decision covered is unchanged).
Unlike Vonage, Twilio Verify's check is keyed by the phone number itself, so there's no request-id
token to sign and verify between the send and verify calls (`workers/api/src/phoneAuth.ts`).
Rate-limited via a small D1 table (`phone_otp_attempts`: 5 sends/hour, 10 checks/15 min per number) —
Twilio also caps sends per number on its own side.

**Secrets needed** (`wrangler secret put <NAME>`, from `workers/api`): `CLERK_SECRET_KEY` (Clerk
Backend API secret key, same one `supabase/functions/id-sign-in` already uses), `TWILIO_VERIFY_SERVICE_SID`
(from a Twilio Verify Service created for Zynalive), plus one Twilio auth pair — either
`TWILIO_API_KEY_SID` + `TWILIO_API_KEY_SECRET` (recommended; Console → Account → API keys & tokens)
or `TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` (Console's main dashboard). Set only one pair.

**Wired up**: `src/app/(auth)/phone.tsx` calls this Worker's `/v1/auth/phone/send` and
`/v1/auth/phone/verify` directly — the Vonage-backed `supabase/functions/phone-otp` is no longer
called from the app (kept in the repo, not deleted, in case of rollback).

## Gift animation clips (20 Dec 2026)

The owner asked for animated gift effects (Lottie). No design tool available could actually author a
transparent-background clip, so the owner chose: add `lottie-react-native` to the app now, and add the
serving side here on Cloudflare, with real `.json` clips supplied separately later by a commissioned
animator (no in-house pipeline yet — `docs/CHANGELOG.md` 0.54.53/0.54.54 have the detail).

- **Storage:** clips live in the existing `zynalive-media` R2 bucket, at `animations/<category>/<id>.json`
  (e.g. `animations/gift/g01.json`). No new bucket.
- **There is no upload endpoint.** A clip is put into R2 directly: `wrangler r2 object put
  zynalive-media/animations/gift/g01.json --file=./g01.json --content-type=application/json`
  (from `workers/api`, needs the Cloudflare API token already saved for this environment). Building a
  staff-auth upload endpoint was deliberately skipped — Phase 4 (staff/admin) hasn't started, and this
  is the smallest change that lets real clips show up once they exist.
- **Serving:** `GET /v1/public/animations/:category` lists what's in R2 for that category (id + the
  object's own etag); `GET /media/animations/:category/:id` serves one clip's JSON, cached as
  `immutable` because the app's own request URL carries that etag as `?v=`, so a replaced clip is
  automatically a new URL.
- **App side:** `src/lib/giftAnimations.ts`'s `useGiftAnimations()` hook fetches the gift category's
  catalog once (cached like `gift-catalog`) and resolves it into per-gift clip URLs; `GiftIcon` plays
  one via `lottie-react-native` when given an `animationUrl`, otherwise shows the static picture exactly
  as before. Wired into `BigGiftBurst` and the combo toasts (`GiftSheet.tsx`) — not the picker grid.
- **Needs `EXPO_PUBLIC_CF_API_URL`** set to `https://zynalive-api.kshahriyar888.workers.dev` for this to
  do anything; unset, it's a no-op (gifts show their static picture, same as before this change).
- **This is the one piece of Phase 1 the app actually calls** — everything else in the phase 1 table
  above (profiles, follows, photo uploads, …) still isn't used by any screen yet.
- **Deployed 23 Dec 2026** (`zynalive-api` version `ea8a5e5a-04dc-436a-9af0-b1a884a3b242`).
  `GET /v1/public/animations/gift` returns `[]` right now because no clips are in R2 yet — that's
  expected until the commissioned animator's `.json` files are uploaded (see **Storage** above).

## Phone sign-in is currently a no-op in every deployed build (28 Dec 2026)

`EXPO_PUBLIC_CF_API_URL` is not set anywhere in the `zynalive` Vercel project's environment
variables (checked all targets, 28 Dec 2026) — so `src/app/(auth)/phone.tsx` always shows "This
feature is not configured yet." on the website. It degrades gracefully (no crash — `callWorker`
throws `Error('not_configured')`, which `errors.ts` maps to that message), but phone sign-in has
never actually been reachable on the deployed website. Whether it reaches EAS-built native apps
depends on their separate build-time env config, not checked here.

**Before setting this in production:** confirm the Worker actually has its Twilio secrets
(`TWILIO_VERIFY_SERVICE_SID` and one of the two auth pairs — see "Secrets needed" above) set with
`wrangler secret put`, from a machine with `wrangler` access; this session's Cloudflare tools don't
expose secret names or values. Turning the URL on without them just changes the error message from
"not configured" to a 500 from the Worker. More importantly, once it's live, phone sign-in sends a
real Twilio-billed SMS per attempt — turning it on is a cost decision, not just a config fix.

## Checks

`cd workers/api && npm install && npm run typecheck && npm test` (12 tests: profile rules, upload rules, token header, webhook signature, phone validation). `npx wrangler deploy --dry-run` bundles to about 116 KB.

## Data while both backends run

Until a whole area (for example chat, or money) moves, Supabase stays the source of truth: the rest of
its server functions still read profiles and rooms there. D1 is refreshed from Supabase with
`scripts/copy-from-supabase.mjs` (or the database tools) until the app's screens are switched.
A new Clerk user gets a D1 profile on their first signed-in call to the Worker (or from the Clerk
webhook, once it is set up).

## Owner steps (done and remaining)

1. Done 11 Dec: Cloudflare API token (Workers Scripts, D1, R2 edit) saved as the environment's network secret for `api.cloudflare.com`. DNS edit for zynalive.com comes later.
2. Optional: Clerk → Webhooks → add endpoint `https://zynalive-api.<your-subdomain>.workers.dev/webhooks/clerk` with events user.created, user.updated, user.deleted. The signing secret goes into the Worker with `wrangler secret put CLERK_WEBHOOK_SECRET`.
3. Then: deploy the Worker, run `scripts/copy-from-supabase.mjs`, and point the app's phase-1 screens at the Worker one by one.
4. New, 24 Dec 2026, for phone sign-in: run the `0002_phone_auth.sql` migration (`npm run db:migrate` from `workers/api`), create a Twilio Verify Service for Zynalive, and set its four secrets (`CLERK_SECRET_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID`) with `wrangler secret put <NAME>` — each one prompts for the value, never typed into chat. Then `npx wrangler deploy`.

## Phase 2: chat (owner decision, 2 Jan 2027 — built and tested, not wired into the app)

Chat (DMs, live-room chat) over Durable Objects + WebSockets, replacing what Supabase Realtime
does for these two surfaces today. Matches the real current contract read from `ChatPanel.tsx`
and `chat/[userId].tsx` rather than inventing a different one.

- **New D1 tables** (`workers/api/migrations/0004_chat.sql`): `messages` (room chat), `direct_messages`,
  `dm_thread_prefs` (the "Delete chat" per-user clear point) — same shape as the Supabase tables
  of the same name, minus the AI-moderation/translation columns that stay out of scope here.
- **Durable Objects** (`workers/api/src/chat.ts`): `ChatRoomDO` (one per room, `idFromName(roomId)`)
  and `DmThreadDO` (one per unordered user-id pair, `idFromName(dmThreadName(a, b))` so both
  participants land on the same instance). Each persists every sent message to D1, then broadcasts
  the saved row (real id/timestamp) to every connected socket — the same "insert, then fan out"
  shape the app already expects.
- **Worker routes** (`src/index.ts`): `GET /v1/rooms/:roomId/chat` and `GET /v1/dm/:otherId/chat`
  (WebSocket upgrades), `GET /v1/rooms/:roomId/messages` and `GET /v1/dm/:otherId/messages` (history,
  REST — the initial load ChatPanel/ChatScreen do today), `POST /v1/dm/:otherId/clear`.
- **Auth**: the verified Clerk user id is checked once in the Worker before a request ever reaches
  a Durable Object (same `verifyClerk` used everywhere else here), then passed in on an internal
  header — never trusted from the object's own request. Browser/RN WebSocket clients can't always
  set a custom header on the upgrade request, so the token travels as `?token=` on that one request
  (same approach Cloudflare's own docs use for WS auth); every other route still uses the
  `Authorization` header as normal.
- **Authorization**: `ChatRoomDO` refuses a post unless the room is currently `live` (same as
  ChatPanel's own stream-scoping) and the sender isn't banned/deleted. `DmThreadDO` refuses a post
  if either side has blocked the other (`isBlockedPair`, same invariant as the Supabase
  `send_direct_message` RPC and `ChatScreen`'s own up-front check).
- **Genuinely out of scope this pass** — flagging honestly rather than quietly skipping:
  - **Room moderation (mute/kick/room-admin)** isn't enforced here — it depends on the room/host
    data model Phase 3 builds (hosts, agencies, room roles don't exist in D1 yet). Every signed-in,
    non-banned, non-blocked user may post. Do not point the app at this until Phase 3 lands, or
    live-room chat temporarily loses moderation.
  - **No real integration test for the WebSocket/Durable Object behavior itself** — this repo's
    `vitest` setup is plain `vitest run`, not `@cloudflare/vitest-pool-workers`, so only the pure
    validation/authorization logic (`chatValidate.ts`) has unit tests (8 new, all passing:
    `cd workers/api && npm test`). The actual DO classes were checked by `npx wrangler deploy
    --dry-run` (bundles clean, both Durable Object bindings resolve) but not exercised end-to-end
    over a real WebSocket connection. Do that (e.g. `wrangler dev` + a manual WS client) before
    pointing any screen at this.
  - **Not deployed.** `0004_chat.sql` has not been applied to the live `zynalive-db`, and
    `wrangler deploy` has not been run. Ask the owner before either.
- **Typecheck**: `npm run typecheck` clean. **Tests**: 23/23 pass (8 new). **Bundle**: `npx wrangler
  deploy --dry-run` succeeds, ~127 KiB.

## ID-document storage (owner decision, 2 Jan 2027 — design only, not built)

The owner asked to start storing CNIC/passport images in Zynalive's own Cloudflare R2. See
`docs/ID_DOCUMENT_STORAGE.md` for the full design: what this actually reverses (today's privacy
page explicitly promises users these photos are never kept), what a safe bucket/access design
needs, and the open questions (retention period, Didit export) that must be answered before any
code is written.
