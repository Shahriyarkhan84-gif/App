# Product requirements (PRD)

**Product:** Zynalive, a live-streaming social app (Android, iOS, web) for Pakistan first, then South Asia.
**Status of each area:** `docs/REMAINING_WORK.md`. **How it's built:** `docs/ARCHITECTURE.md`. **Money rules:** `docs/ECONOMY.md`.

## Problem and goal

People want to watch and support creators live, and creators want a simple way to earn from it in their own currency. Zynalive gives viewers live rooms, chat and gifts; gives hosts earnings they can withdraw; and gives agencies and resellers a fair, transparent way to grow the network. It stays safe for adults only (18+), with identity checks for anyone who earns.

## Users

| User | Needs |
|---|---|
| **Viewer** | Find good lives fast, chat, follow, send gifts, buy diamonds cheaply and safely |
| **Host** | Go live in seconds, look good (beauty, filters), grow fans, PK battles, clear earnings and withdrawals |
| **Agency owner / staff** | Recruit hosts with a code, see their stats and commission, manage applications and diamond balance |
| **Reseller** | Sell diamonds to buyers (JazzCash/Easypaisa outside the app) and send them in-app |
| **Owner / admin** | Approve hosts and agencies, review withdrawals and refunds, moderate, set prices, read AI briefings |

## Core features (in scope)

1. **Accounts:** sign-up with email, Google or Apple; email verification; password reset; 18+ age check; delete account.
2. **Discover:** Home feeds (Following, Popular, Nearby, New), search by name or 8-digit ID, rankings, events.
3. **Live:** solo lives, multi-guest and audio parties, PK battles, chat (slow mode, admins), gifts with animations, host tools (beauty, filters, HD, mirror, recorder, comments, newcomers, share).
4. **Economy:** diamonds bought by card (Stripe), Google Play or App Store; gifts split between host, stream pool and platform; host beans withdrawn after an ID check; agency commission paid by the platform.
5. **Memberships:** VIP (monthly paid tiers VIP / Super VIP / Diamond VIP via Stripe Billing, cancel any time; formerly "SVIP"). The earned VIP levels were removed on 6 Nov 2026.
6. **Agencies:** apply to create (owner approves), join with a 4-digit code, agency portal on the web (agency.zynalive.com).
7. **Resellers:** official list in the app; reseller center on the web (reseller.zynalive.com).
8. **Social:** follow, fans, fan club, DMs with requests, blocks, notifications (in-app and push).
9. **Safety:** AI moderation (proposes; owners approve heavy actions), reports, room bans, word filters, audit logs.
10. **Compliance:** privacy policy, terms, cookie consent on the web, analytics off switch, data deletion (docs/legal/).

## Out of scope for now

SMS notifications; JazzCash/Easypaisa direct integration (resellers instead); live captions during a stream; HDR live ingest; marketing/SEO automation.

## Requirements that never change

- Never trust the client for roles, balances, prices or payment success; money moves only through server functions with provider-verified data.
- 18+ only; identity checks before anyone earns.
- Every screen handles loading, success, error, empty, offline, permission and disabled.
- Secrets stay on the server; only `EXPO_PUBLIC_*` values ship.

## Success measures

DAU/MAU, D1/D7 retention, share of viewers who send a gift, average revenue per paying user, host D30 retention, withdrawal time, and moderation response time (definitions: `docs/AI.md` KPIs).

## Launch blockers (4 Nov 2026)

Supabase Pro (backups), Clerk production instance, Stripe live keys, store products and payout provider, and a lawyer's review of `docs/legal/`.
