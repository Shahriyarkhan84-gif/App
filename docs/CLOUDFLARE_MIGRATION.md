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
| 1 | Profiles, follows, blocks, notifications, photo uploads, public catalog (gifts, events, live rooms) | **Live** 11 Dec 2026 at https://zynalive-api.kshahriyar888.workers.dev. Data copied (56 profiles, 72 gifts, 1 follow, 3 rooms). The app does not call it yet |
| 2 | Chat (DMs, live chat) and live updates (Durable Objects + WebSockets instead of Supabase Realtime) | Not started |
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
| POST | `/webhooks/clerk` | Clerk (Svix signature) |

## Checks

`cd workers/api && npm install && npm run typecheck && npm test` (7 tests: profile rules, upload rules, token header, webhook signature). `npx wrangler deploy --dry-run` bundles to about 26 KB.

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
