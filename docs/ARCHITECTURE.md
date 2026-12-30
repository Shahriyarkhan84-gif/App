# Zynalive architecture

Related: PRD.md (what and why), DATABASE.md, SECURITY.md, DESIGN_SYSTEM.md, CODE_STYLE.md, TESTING.md, legal/ (privacy and compliance).

South-Asia-first live streaming and social platform. This repo implements the
**Phase 1 foundation** of the master architecture: the user/host mobile app,
the shared backend, the coin & gift economy, safety, and the AI system running
in the background as LangGraph agents. The status of every product and screen
is tracked in [REMAINING_WORK.md](REMAINING_WORK.md).

```
                        👑 Owner
                           │  (Owner console — h1.zynalive.com, /owner in the app; OWNER_ADMIN only.
                           │   The admin console, admin.zynalive.com, /admin, is the same console
                           │   minus the owner-only sections — see SECURITY.md "Roles". Target IA for
                           │   a full 14-section owner dashboard: OWNER_DASHBOARD_SPEC.md, not built.)
                    🧠 AI CEO (LangGraph supervisor)
          ┌────────────────┼────────────────┐
     💰 Finance AI     🎁 Economy AI     📡 Streaming AI      ← parallel branches
   Agency·User·Fraud  Host·Gift·Wallet  LiveKit·Cost·Quality
          └────────────────┼────────────────┘
                     ai_reports + ai_actions (proposals → owner approval)

 Expo app (iOS/Android/Web) ── Clerk JWT ──> Supabase Postgres (RLS + RPCs) ── Realtime ──> app
        │                                        ▲        │ ai_jobs queue
        │ livekit-token (edge fn)                │        ▼
        └────────> LiveKit (WebRTC, simulcast) ──┘   agents/ worker (LangGraph + Claude)
                         │ webhook                     moderation · fraud · support ·
                         ▼                             creator assist · translation ·
                  livekit-webhook (edge fn)            recommendations · AI CEO
 Stripe Checkout ──> stripe-webhook (edge fn) ──> internal_credit_payment() ──> coins

 Upload pipeline:  app ──> uploads/<host>/<asset> ──┐
 Live pipeline:    LiveKit egress (record_live) ────┤──> media worker (WORKER_QUEUES=media)
                                                    │    ffprobe → HDR detection (PQ→HDR10, HLG, SDR)
                                                    │    → 4K HDR · 1080p HDR · SDR fallback ladder
                                                    │    → fMP4 HLS + VIDEO-RANGE master (adaptive bitrate)
                                                    └──> media/<asset>/master.m3u8 ──> expo-video player
                                                         + 🤖 Subtitles (Whisper → Claude translation → HLS tracks)
 Localization layer: src/lib/i18n (en · ur (RTL) · hi · bn), region default language
 Engagement layer:   PK battles + events (gifting races, battle leagues) scored by triggers
 Regional variants:  regions (currency, language, timezone, features) → regional pricing
 White label:        brands/<id>/brand.json → app.config.ts (name, ids, icons) + src/lib/brand.ts
                     (theme preset, feature switches); one backend per client
```

**Moving to Cloudflare (11 Dec 2026).** Target: Clerk users, Cloudflare Workers backend, D1 database, R2 files. Done in phases while Supabase keeps running; see [CLOUDFLARE_MIGRATION.md](CLOUDFLARE_MIGRATION.md).

**White label.** The app is sold to clients as separate copies: each client gets their own build
and backend. The brand (name, logo, colours, features) comes from `brands/<id>/brand.json`, chosen
with `BRAND=<id>` at build time. See [WHITE_LABEL.md](WHITE_LABEL.md).

## Components

| Layer | Tech | Where |
|---|---|---|
| Mobile + web app | Expo SDK 57, Expo Router, React Native 0.86 | `src/` |
| Auth | Clerk (email code, Google, Apple) → Supabase third-party auth | `src/app/(auth)`, `src/lib/supabase.tsx` |
| Database | Postgres (Supabase) with RLS; all money/role/moderation writes are `security definer` RPCs | `supabase/migrations/` |
| Realtime | Supabase Realtime (chat, gifts, rooms, wallet, notifications) | `src/lib/hooks.ts` `useRealtime` |
| Live video | LiveKit: tokens minted server-side, adaptive stream + dynacast, 1080p simulcast (360p/720p fallback layers) | `supabase/functions/livekit-*`, `src/components/LiveStage*.tsx` |
| Payments | Stripe Checkout (coin packages), verified webhook, refunds, disputes | `supabase/functions/coins-checkout`, `stripe-webhook` |
| Redis | Upstash — rate limiting for token/checkout endpoints | `supabase/functions/_shared/redis.ts` |
| AI system | LangGraph worker + Claude (structured outputs), Postgres job queue | `agents/` |
| Email | Resend (welcome) | `supabase/functions/_shared/email.ts` |
| Analytics / errors | PostHog, Sentry | `src/lib/analytics.ts`, `src/lib/sentry.ts` |
| Feedback | ProductBridge board link | Profile → Share feedback |
| Web hosting | Vercel (static Expo web export) | `vercel.json` |
| Workers hosting | Render Blueprint: AI agents + media worker (Docker, us-east next to the database) | `render.yaml`, `docs/HOSTING.md` |
| Media pipeline | Supabase Storage (`uploads` private, `media` public; `media` moves to Cloudflare R2 bucket `zynalive-media` when the worker has the R2 keys) + media worker (ffmpeg: libx264/libx265/zscale; Whisper) | `supabase/migrations/…25010000_media_pipeline.sql`, `agents/zynalive_agents/media/`, `src/app/videos/` |
| Localization | typed catalogs + provider, expo-localization (RTL) | `src/lib/i18n/` |
| Regions & events | `regions`, regional `coin_packages`, `events` + scoring triggers | `…25030000_regions_events.sql`, `src/app/events/` |
| GraphQL | Supabase `pg_graphql` at `/graphql/v1`, same token, grants and RLS as REST | `src/lib/graphql.ts`, `docs/GRAPHQL_N8N.md` |
| Health checks | Every 5 min (pg_cron → `health-check`): login (Clerk), live (LiveKit), wallet, API, chat, storage, payments (Stripe). Safe fixes only (payments Stripe confirms, rooms LiveKit closed); riskier items become `ai_actions` proposals; alerts + weekly report by email (and WhatsApp/Slack through `ALERT_WEBHOOK_URL`) | `supabase/functions/health-check`, `_shared/health.ts`, `20261210020000_health_checks.sql` |
| Automations | n8n on Render: owner alerts, daily report, queue reminders; read-only `automation` views; signed DB → n8n events | `render.yaml`, `automation/n8n/`, `docs/GRAPHQL_N8N.md` |
| Code splitting | Expo Router async routes on web (one chunk per screen); LiveKit behind one on-demand import | `app.json`, `src/components/LiveLazy.tsx`, `LiveKitParts.ts` |
| Portals | Agency portal and reseller center are web-only on their own subdomains; the phone app links out | `vercel.json`, `src/lib/portals.ts`, `src/lib/subdomain.ts` |
| Consent | Analytics consent: switch in Settings → Privacy (website off by default, no banner) | `src/lib/consent.ts`, `src/app/privacy-settings.tsx` |
| Design system | Glass kit tokens and components (Figma Kit page) | `src/lib/theme.ts`, `src/components/ui.tsx`, `docs/DESIGN_SYSTEM.md` |
| Menus | 8-style menu kit (grid, side menu, tab bar, FAB, sheet, three dots, rail, rudder); main nav = tab bar with raised Go-live + | `src/components/Menus.tsx`, `src/app/(tabs)/_layout.tsx`, `src/app/menus.tsx` |

"Microservices" from the architecture (auth, streaming, chat, economy, payments,
creator-payouts, agencies, notifications, moderation, recommendations, AI,
analytics) are implemented as **modules of one Postgres schema + a handful of
edge functions + one worker**. That keeps transactions (e.g. gift → earnings →
ledger) atomic. Split out services only when load or team structure demands it.

## Caching

- **On the phone** (`src/lib/hooks.ts`): each screen's last result is kept per account in memory
  and saved to AsyncStorage (`zl-cache:v1:<user id>`, newest first, ≤300 KB, entries under 12 h).
  `LaunchGate` loads it before the first screen (≤0.5 s), so a cold start shows the last Home /
  Party / Wallet / Messages at once and refreshes in the background. Results under 30 s old are
  not refetched (10 min for the gift and frame catalogs); pull-to-refresh always fetches. A
  different account starts empty; sign-out deletes that account's saved copy.
- **In the database**: `get_rankings` serves a shared copy for 60 s (15 s for live viewers) from
  `private.rankings_cache`; one caller recomputes when it expires while the rest get the previous
  copy. Gift totals use tallies (see `docs/ECONOMY.md`).
- **Showing stale data (30 Dec 2026)**: every screen handles 7 states — loading · success · error
  · empty · offline · permission · disabled (`src/components/StateView.tsx`). When a background
  refresh fails or the device is offline *and* the screen still has a last-known-good result
  (`useAsync`/`useFocusedAsync`'s `loadedAt`), `resolveState` returns `success` with
  `stale: true` instead of silently dropping that signal; `StateView` then renders a muted
  "Updated Xm ago" caption (`StaleBadge`, `src/lib/time.ts`'s `agoParts`, translated
  `state.stale.*` keys) under the screen's header, above its content. Purely informational: it
  never gates or substitutes for a real check, and money/role/balance reads still go through
  `security definer` RPCs as normal — this only says the numbers on screen might be a little old.
  Wired into `wallet.tsx`, `svip.tsx`, `reseller-center.tsx`, `tasks.tsx`, `host/history.tsx`,
  `host/dashboard.tsx`, `notification-settings.tsx`, `withdrawal-records.tsx`, `blocked.tsx` and
  `connections.tsx` so far; other `resolveState` call sites can opt in by passing their hook's
  `loadedAt` through.

## Request flows

**Watch live** — app reads `rooms` (RLS) → calls `livekit-token` (verifies
Clerk JWT, account + room bans, room is live) → joins LiveKit as subscriber-only.
Viewer counts come back through the LiveKit webhook into `rooms.viewer_count`
and out to clients via Realtime.

**Go live** — `become_host()` (Host ID = the user's 8-digit ID + room) →
`go_live()` creates a `streams` row and notifies followers → `livekit-token`
with `as: host` grants publish rights for camera + mic only.

**Becoming a host (17 Dec 2026)** — ID verification now gates the HOST role itself, not just
earning: `become_host()` refuses a brand-new user (`verification_required`) unless they already
have an approved `host_applications` row (`host-application` Edge Function → Didit ID + face +
liveness → `internal_submit_host_application()`), or already have a `hosts` row — including every
host that existed before this change (`hosts.grandfathered = true`, backfilled once). A
grandfathered host keeps streaming unverified: `go_live()`'s own verification check (separately
togglable, `host_verification.required_to_go_live`, off live) exempts them, and the client's
`needsVerification` (`create.tsx`) does too. The gate on `become_host()` itself has its own switch,
`host_verification.required_to_become_host` (defaults on, independent of `required_to_go_live`).
**Manual staff verification (18 Dec 2026)** — `verify_zynalive_id(p_user, p_note)` lets a platform
admin (any user) or an agency's own owner/manager (their own agency's users only) skip the Didit
pipeline entirely and promote someone straight to a verified HOST — in the admin console or the
Agency portal. `hosts.verification_method` (`'ai' | 'manual'`) then distinguishes Didit's own
approval from a human one. See `docs/HOST_VERIFICATION.md`. Suspend/ban with a video evidence
buffer and the full ID Management dashboard from the owner's architecture spec are later phases,
not built yet.

**Chat** — `send_chat_message()` checks status, room bans, rate limits,
duplicates and the word filter, inserts, and enqueues `moderate_message` for
the Moderation agent, which can hide the message and warn the sender.

**Gift** — `send_gift(room, gift, qty, idempotency_key)` locks the sender's
wallet, dedupes on the key, debits, splits 90/5/5, credits creator earnings,
and writes ledger rows — one transaction. See [ECONOMY.md](ECONOMY.md).

**Buy coins** — `coins-checkout` creates a pending `payments` row priced from
`coin_packages` (never from the client) and a Stripe Checkout session. Only the
signed Stripe webhook, or `payments-reconcile` asking Stripe directly (the safety net when the webhook is late), calls `internal_credit_payment()`.

**Upload a video** — `create_media_upload()` reserves the asset and fixes the
object name → the app uploads to `uploads/<host id>/<asset>.<ext>` →
`submit_media_upload()` checks the object exists and queues `media_process` →
the media worker probes, detects HDR, encodes the ladder and calls
`internal_media_ready()` (SDR rung mandatory) → the owner is notified and
`media_subtitles` is queued if the video has audio. Players load
`<media_base>/<asset>/master.m3u8`: HDR displays pick the PQ/HLG variants,
everything else the SDR ladder, and bitrate adapts to the network.

**Live → replay** — with `media.record_live` on, `livekit-webhook` starts a
participant egress when the host joins; on `egress_ended` the recording is
registered with `internal_register_live_recording()` and goes through the same
pipeline. WebRTC live video is SDR, so replays come out SDR; HDR applies to
uploads (true HDR *live* needs an HEVC/HDR ingest such as RTMP/SRT, not built).

**Events** — admins publish an event (global or per region). Triggers on
`gifts` and ended `pk_battles` update `event_scores`; the worker finalizes
ended events (`event_results`, winner notifications).

**AI** — Postgres RPCs enqueue `ai_jobs`; the worker claims them with
`FOR UPDATE SKIP LOCKED`, runs the matching LangGraph graph, and writes results
back. Low-impact actions (hide message, warning) are automatic; anything that
restricts an account or touches money becomes an `ai_actions` proposal that an
owner approves in the command center. See [AI.md](AI.md).
