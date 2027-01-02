# Moving live streaming from LiveKit to Amazon IVS

Owner decision, 2 Jan 2027: reverse the 11 Dec `docs/CLOUDFLARE_MIGRATION.md` decision that kept
LiveKit, and commit to replacing it with Amazon IVS. **This document is a scoping study, not an
implementation.** No code changes in this pass — every claim below is checked against the code
that actually ships today, and every gap this environment could not verify is named as such.

## What LiveKit actually does today (enumerated from the code, not assumed)

| Area | File(s) | What it does |
|---|---|---|
| Token issuance | `supabase/functions/livekit-token/index.ts` | Mints a scoped `AccessToken` (viewer, host, or party guest) after checking room membership/ban/seat state server-side. Rate-limited 30/min per user. |
| Solo live broadcast | `src/components/LiveStage.tsx` (+ `.web.tsx`, `.types.ts`), `src/app/live/[roomId].tsx`, `src/app/host/live.tsx` | `@livekit/react-native`'s `LiveKitRoom`: host publishes 1080p with simulcast, viewers subscribe with adaptive streaming (LiveKit auto-picks the simulcast layer for the viewer's bandwidth). |
| Party / multi-guest video | `src/components/PartyStage.tsx` (+ `.web.tsx`), `src/components/PartySeats.tsx` | Up to 5 video seats publish simultaneously in one room (`video_party_5_seats` migration) — multi-publisher, not one-way. |
| Guest seat (solo live) | `src/components/LiveGuest.tsx` | One viewer at a time can be invited onto camera/mic in an otherwise one-way solo live — same seat model as party rooms. |
| PK battles | `src/components/PkBattle.tsx`, `src/components/LiveLazy.tsx` (`OpponentStage`) | Two rooms' video feeds shown split-screen simultaneously — each side is its own LiveKit room, composited client-side. |
| Moderation enforcement | `supabase/functions/livekit-enforce/index.ts`, `supabase/functions/_shared/livekit_enforce.ts` | Revokes a kicked/banned user's live access immediately (tokens last 2h otherwise) — called right after a ban/kick RPC and via the webhook. |
| Viewer counts / stream end | `supabase/functions/livekit-webhook/index.ts` | LiveKit's own webhooks drive viewer-count updates and stream-end bookkeeping. |
| Recordings | `supabase/functions/live-record/index.ts`, `supabase/functions/_shared/egress.ts`, `_shared/recording.ts` | LiveKit *participant egress* records a host's own stream straight into the existing `uploads` Supabase Storage bucket (S3-compatible endpoint), feeding the same HDR/adaptive-bitrate pipeline as normal uploads. Gated by `platform_settings.media.record_live`. |
| Face-detection ownership | `src/components/FaceCheck.tsx` / `.web.tsx` | Explicitly says the no-face moderation rule only runs on the web host today because "LiveKit owns the camera" on native and a detector would need a new native module — this is an existing, already-accepted gap, not something IVS introduces. |
| Health monitoring | `supabase/functions/health-check/index.ts`, `_shared/health.ts` | Part of the 5-minute automated health check pings LiveKit itself. |

That's 2 native components (with separate native/web variants), 3 screens, 4 Edge Functions, 3
shared helper modules, and one explicit pre-existing limitation (face-check) — all load-bearing,
all currently shipping to real users.

## What Amazon IVS can and can't do as a replacement

**Plain IVS (Low-Latency / Real-Time channels) is fundamentally one-way**: RTMP ingest → HLS
playback. It maps cleanly onto exactly one row above — solo live broadcast, viewer side — and
nothing else:

- **No first-party Expo/React Native broadcast SDK.** Viewers can play an HLS stream with a
  standard video player, but a *host* publishing from the app needs either a custom native module
  or a community library (e.g. `react-native-nodemediaclient` for RTMP push) — this is new native
  code, not a drop-in swap of `LiveKitRoom` for an IVS equivalent. **This cannot be verified by
  building/running it in this sandboxed environment — no real device, no AWS account, no way to
  confirm a chosen library actually publishes a usable RTMP stream from an Expo app today.**
- **Multi-publisher (party rooms, guest seats, PK battles) is a different product**: "IVS
  Real-Time Streaming" (Stages), not the broadcast channel product. It has its own, separate SDK
  situation. **Whether it has usable React Native support at all could not be confirmed here** —
  this environment has no live access to current AWS documentation or a way to test an actual
  Stages SDK integration. This is the single biggest unknown in the whole migration and must be
  answered by a real spike before anything else is planned in detail.
- **Recordings** move from LiveKit egress → the existing `uploads` bucket, to IVS's own recording
  configuration → S3. This changes the upload pipeline's ingestion point, not just a vendor name.
- **Moderation enforcement** (`livekit-enforce`'s "revoke access immediately" pattern) has an IVS
  equivalent (stopping/restarting a channel, or Stages' participant controls) but the exact API
  shape is a separate thing to design, not assumed to carry over unchanged.

## What changes operationally

- **AWS account + billing** — none of this exists in this repo/environment today. IAM users, a
  chosen region (check IVS is actually offered there), billing alerts.
- **Cost**: IVS bills per hour broadcast and per hour watched, plus S3 storage for recordings.
  **Real pricing must be pulled from the AWS IVS pricing page and calculator for the actual
  expected room-hours and concurrent-viewer load before approving anything** — no number here
  should be treated as a budget estimate; none was available to check from this environment.
- **New native build required either way** (broadcast needs new native code) — this cannot ship
  as an OTA update; it's a new EAS build, store review, and a rollout curve like any native change.

## A real phased plan (side-by-side operation is mandatory, not optional)

A live-streaming core feature cannot be cut over in one step — every step needs a way back, same
convention as `docs/CLOUDFLARE_MIGRATION.md`'s own money-migration rule.

1. **Technical spike (first real step).** One test room, one host, on a real device: confirm
   RTMP publish from the app and HLS playback actually work end-to-end, before anything else is
   built or promised. Needs: an AWS account with billing approved, a test device, and someone to
   actually run the test (not verifiable in this sandbox).
2. **Interactive-path proof-of-concept**, specifically on IVS Real-Time Streaming (Stages), for
   party/guest-seat/PK-battle equivalents — the highest-risk unknown. Don't proceed past this
   point until it's proven viable (or a decision is made to keep LiveKit for these three features
   specifically and use IVS only for solo broadcast — a valid fallback, not assumed here).
3. **New native build** with whatever broadcast library the spike validated, run in parallel with
   the existing LiveKit-based build (both installed, different test groups) — not a replacement
   build yet.
4. **Gradual rollout with a real rollback path**: LiveKit stays live and fully functional until
   IVS is proven at equivalent reliability on real traffic, mirroring the existing Cloudflare
   plan's own "every step has a way back" rule. Recording pipeline, moderation enforcement, and
   webhook-driven viewer counts all need their own tested IVS equivalents before the old ones are
   retired — not assumed to "just work" by similarity to the LiveKit version.

## What the owner needs to provide to start step 1

An AWS account with billing approved for IVS usage, a region choice, and a real device to test
actual publish/playback on. Nothing further in this plan can be de-risked without that spike
actually running.
