# Remaining work

Status of the 15 products against this repo (not the architecture's "done"
labels, which describe the design). ✅ built & tested · 🟡 partial · ⬜ not started.

| # | Product | Status | What exists / what's missing |
|---|---|---|---|
| 1 | User/viewer app | ✅ | Login, profile, home feeds (following/popular/nearby/new), Party search (rooms, people, 8-digit ID), rankings, watch live, chat, gifts, follow, DMs, notifications, wallet |
| 2 | Creator/host system | ✅ | Become host, Didit identity verification, go live (camera/mic), room admins (≤5), moderation actions, stream summary + AI coaching, earnings & withdrawals |
| 3 | Agency system | 🟡 | Schema, isolation, RPCs (create agency, members, recruit unassigned hosts). 4-digit agency codes used in host verification; in-app **Agency portal** (code + share/rotate, stats, hosts, applications); owner creates agencies by manager's 8-digit ID; **reseller recharge link** (zynalive.com/recharge?a=code, margin recorded). **Missing: agency web dashboard (9 sections), adding agents/managers from the portal, paying out reseller margins** |
| 4 | Agent system | 🟡 | Agent membership role with no financial access. **Missing: recruitment UI** |
| 5 | Owner/admin platform | 🟡 | Owner command center (AI CEO briefing, AI proposals, reports, withdrawals, settings). Owner confirmed the management-architecture redesign and the real build has started: `AdminConsole.tsx`/`Dashboard.tsx` now carry a shared `ConsoleTopNav` + grouped `AdminSidebar` (owner gets the architecture doc's 14 items + "Operations" group; admin keeps today's flat 20-section list) + `SectionSubTabs` — no `Section` key removed, same screens underneath. **Missing: agency/reseller consoles still need the same shell (next); the one real content gap is a Reports & Analytics/BI screen** — admin-side Reseller Management was never actually missing (`ResellersSection` already existed) |
| 6 | Live streaming infra | ✅ | LiveKit tokens/webhooks, adaptive stream, dynacast, 1080p simulcast. **Upload/VOD pipeline + HDR detection → HDR10/HLG → 4K HDR · 1080p HDR · SDR fallback → adaptive HLS** (media worker), live recordings → replays. Limit: live WebRTC is SDR; HDR *live* would need an HEVC/HDR ingest (RTMP/SRT) |
| 7 | Coin + gift economy | ✅ | Ledger, 90/5/5 gift engine, purchase money path, idempotency, concurrency-tested |
| 8 | Payment + withdrawal | 🟡 | Stripe purchases (web), **Google Play / App Store in-app purchases (app, needs store products + secrets)**, refunds, chargebacks, withdrawal review. **Automatic payouts built (off until a payout provider account is connected: `PAYOUT_PROVIDER` + adapter in `_shared/payouts.ts`).** **JazzCash/Easypaisa: not integrated (owner's decision); users pay official resellers instead (Wallet → reseller list, 30% off, outside store builds).** **Missing: coin→PKR rate decision** |
| 9 | Chat + social | ✅ | Room chat, DMs, follows, blocks, word filters, anti-spam |
| 10 | Ranking + events | ✅ | Rankings, PK battles, **events** (gifting races, PK battle leagues, per region, leaderboards, rewards, auto-finalize). Coin prizes are paid by an owner, not automatically |
| 11 | Safety + moderation | ✅ | AI moderation, reports, room admin, action ladder, audit logs |
| 12 | AI platform | ✅ | AI CEO + all 7 branches incl. **subtitles** (Whisper + Claude translation, VOD and live replays). Live captions during a stream not built |
| 13 | Marketing + SEO | ⬜ | AI Growth Manager / SEO AI not started |
| 14 | Notifications | 🟡 | In-app (DB + realtime), email (welcome) and **push (0.11.1: all notifications, messages, "is live now"; needs FCM/APNs credentials in EAS and `private.push_config`)**. **Missing: SMS** |
| 15 | Analytics | 🟡 | PostHog events; DAU/MAU/D7 retention/revenue in AI CEO KPIs. **Missing: ARPU/LTV/CPA/ROAS dashboards (need marketing spend data)** |

## Also pending

- Hosting (`docs/HOSTING.md`): create the Vercel project for the website and the Render Blueprint for the two workers (the connected Vercel account can't create projects from here: 403). Vercel Hobby is non-commercial; move to Pro (or Cloudflare Pages) before selling coins on the web.
- Hosted project (checked 2026-10-19): every repository migration up to `20261018010000` is applied and recorded. **Not applied yet:** `20261019010000_bug_fixes.sql`, `20261019020000_analysis_fixes.sql` and `20261019030000_security_fixes.sql` (in that order; the owner applies them in the SQL editor), then deploy every Edge Function (shared code changed) including the new `pay-session`. Owner security settings: set `CNIC_HASH_KEY`; turn off Supabase Auth email sign-ups and anonymous sign-ins (Authentication → Sign In / Providers). Open from the security audit: storage quota on the public `avatars` bucket; a least-privilege database role for the media worker. Agency portal and Me lifetime totals can trail by gifts still in flight. Run the load test against a staging project before big events.
- EAS Observe: `expo-observe` is installed but not imported. With the next APK (bump `version` in `app.json` so older APKs stop receiving JS that needs it): wrap the root layout in `ObserveRoot` (with `errorBoundaryFallback`), call `Observe.configure({ integrations: { 'expo-router': true } })` at module scope in `src/app/_layout.tsx`, call `markInteractive()` from the entry screens (Home, sign-in), and set `uploadSourceMaps: true` on the production build profile. Docs: https://docs.expo.dev/eas/observe/get-started/
- Anyone can go live without an ID check (`host_verification.required_to_go_live` = `false` on the hosted project since 2026-10-08, owner's decision); the ID check is required to withdraw and for the Host badge/agency link. `host-application` (Didit ID + face match) is deployed (2026-10-05); it needs the `DIDIT_API_KEY` secret and at least one active agency (applicants must enter a 4-digit agency code).
- Hosted project settings set by hand: `media.covers_base` = `https://<project-ref>.supabase.co/storage/v1/object/public/covers` (2026-10-05). Each new environment needs its own value (see `docs/ENVIRONMENT.md`), or `set_room_cover` raises `not_configured`.
- Hosted project settings set by hand: `media.media_base` (2026-10-05), alongside `covers_base`.
- Host auto-approval is opt-in (`host_verification.auto_approve`, default off in code). On the hosted project the owner turned it **on** (2026-10-05). Since 0.9.64 it also needs Didit passive liveness Approved on the "holding CNIC" photo; until `20261019020000_analysis_fixes.sql` is applied, `host-application` sends applications without a passed liveness check to a person. Didit-declined applicants are declined; "In Review", an unreadable age or a failed liveness check waits for the owner.
- Speed: the Supabase project is in us-east-1 (~250 ms each way from Pakistan). Moving to ap-south-1 (Mumbai) would roughly halve every load; it needs a new project and data migration. Following on Home only covers the top 200 live rooms. Speed audit items not done yet: single-wave Messages/Fans/Gifts/friends counts, a leaf component for the 1 s PK timer, `(select is_platform_admin())` in RLS policies (indexes added in `20261010020000_indexes.sql`; `gifts.room_id` deliberately left out); Clerk production instance.
- Still open from the 50-user run and AI reviews: message translation is not shown in DMs; no refund UI in the command center; DMs have no AI moderation (word filter and the 3-message limit to strangers only); earnings hold is 14 days while card disputes can arrive later (owner decision: consider `hold_days` ≥ 60); chat polls every 15 s and party reloads 6 queries per seat change (move to realtime payloads before large rooms). Fixed 2026-10-19 (0.9.63): kicks/seat removals reach LiveKit at once, late room_finished, unconnected lives, abandoned seats, duplicate replays, host diamonds after restart, profile photo addresses, DM keyboard, unread dot. PK scores come from gifts only (no LiveKit counts), so the old "double-count" note no longer applies.
- Design canvas screens not built yet: likes, agency web dashboard. Voice/video party rooms and the host dashboard are built; `livekit-token` and `livekit-webhook` are deployed to the hosted project (2026-10-05); going live needs the `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` and `CLERK_ISSUER` Edge Function secrets and the LiveKit Cloud webhook pointed at `/functions/v1/livekit-webhook`. `host-application`, `delete-account`, `coins-checkout` and `stripe-webhook` are deployed too (2026-10-07; they need `CLERK_SECRET_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `SITE_URL`, and the Stripe webhook endpoint pointed at `/functions/v1/stripe-webhook`). The Clerk webhook is deployed (0.9.40) but its signing secret is missing (0.9.48); the Didit webhook is not deployed yet. `charge.dispute.closed` with `warning_closed`/`prevented` needs the round-5 SQL.

- Localization: the layer and ur/hi/bn catalogs exist; screens outside tabs, states, profile menu, settings, videos and events still show English (move their strings into `src/lib/i18n/en.ts` as they're touched). Server notification copy is English.
- Regions: withdrawals are PKR-only (`pkr_per_coin`); other regions need their own payout rate + rails before `features.withdrawals` is switched on. Inactive markets (ID, MY, TR, Gulf, PH, NP) need coin packages before activation.
- Media: resumable (TUS) uploads for very large files; storage lifecycle rule to purge removed videos; AI visual moderation of uploads (reports + admin takedown only for now); host-profile video tab.
- NestJS stack: the media worker still talks to Supabase; pointing it at `apps/api` means calling the `/internal/media/*` endpoints and reading IVS recordings from S3.
- Web dashboards for Agency (9 sections) and Owner (14 sections) beyond the command center. The Owner dashboard's target IA (with a gap table against today's console) is written up in `docs/OWNER_DASHBOARD_SPEC.md` (18 Dec 2026, owner) — not built yet. Six Figma layout options (A-F, spacious and compact) are done; the owner then gave a revised 20-item sidebar list (splits VIP/SVIP, Agency and Reseller out on their own, adds Notifications/Security Center/Audit Logs/System Monitoring as top-level), mocked up as its own redesign. Still nothing built — the 1-14 gap table needs re-mapping to the 20-item list once the owner confirms it's final, then pick a structure and build.
- End-to-end tests for mobile flows (viewer join→chat→gift→leave; host go-live→end→summary) — needs a dev build on a device farm (e.g. Maestro on EAS). Component tests exist (`npm test`, jest-expo + React Native Testing Library) for shared UI, the tab bar, theme and time formatting; extend them as screens change.
- Store review: in-app purchases are built (0.11.0). To switch them on: create the five `zynalive_diamonds_*` consumable products in Play Console and App Store Connect, set the store secrets (docs/ENVIRONMENT.md), deploy `iap-verify` and `store-notifications`, point Apple's App Store Server Notifications (v2) and a Google Pub/Sub push subscription for Real-time developer notifications at `/functions/v1/store-notifications`, then build app 1.2.0.
- Store listing: publish the web build so `/privacy` and `/account-deletion` have public URLs (their placeholders are filled).

## Launch checklist (0.13.34, 4 Nov 2026)

| # | Item | Status |
|---|---|---|
| 1 | Real login and logout | Built (Clerk email + password, Google/Apple; Settings → Sign out). **Still on Clerk test keys (`pk_test`)** — needs the Clerk production instance before launch. |
| 2 | Password reset | Built (`(auth)/forgot-password.tsx`, email code). |
| 3 | Email verification | Built (sign-up email code, `complete-sign-up.tsx`). |
| 4–6 | Loading, empty, error states; clear errors | Built (`StateView` on data screens, `friendlyError` messages). |
| 7 | Form validation | Built on forms (inline errors, disabled buttons until valid; server re-checks). |
| 8 | Rate limiting | Built: 14 user-facing Edge Functions (Upstash, Postgres fallback) and sensitive RPCs; webhooks are signature/provider-verified instead. |
| 9 | Database backups | **Missing: Supabase Free plan has no automatic backups.** Upgrade to Pro (daily backups, 7 days) before taking real money. |
| 10 | Row level security | On for every public table; security advisor clean except by-design items. |
| 11 | API keys off the frontend | Only `EXPO_PUBLIC_*` public keys in the app; secrets only in Supabase. |
| 12 | Mobile layout | Built mobile-first (390 px designs, safe areas). |
| 13 | Custom 404 | Built (`+not-found.tsx`). |
| 14 | Analytics | PostHog installed. |
| 15 | Error tracking | Sentry installed. |
| 16–17 | Privacy policy, terms | `/privacy`, `/terms`. |
| 18 | Delete account | Settings → Delete account (`delete-account` function). |
| 19 | Onboarding | `onboarding.tsx` (birth date, interests). |
