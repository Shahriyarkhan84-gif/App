# Apple App Store Review Guidelines — Zynalive compliance

Zynalive is an 18+ live-streaming app (go-live, party rooms, PK battles, real-time chat) with
virtual gifts bought with coins ("Diamonds" in the app), host payouts from diamonds ("Beans" in
the app), VIP monthly subscriptions, and a real-money in-room mini-game (X·Y·Z). This tracks the
sections of the [App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
most relevant to those features. Not a lawyer; items marked **lawyer** need a real one before the
owner relies on this. Guideline text fetched 23 Dec 2026 — re-check before any App Store submission
since Apple edits this page without a version number.

## 3.1.1 In-App Purchase

**Requires:** unlocking in-app currency, content or features must use Apple's in-app purchase,
not an app's own payment mechanism.

**How Zynalive handles it:** `src/lib/storeBilling.ts` wraps `expo-iap`; buying diamonds on iOS
calls `mod.requestPurchase({ type: 'in-app', ... })`, Apple's StoreKit sheet opens, and
`supabase/functions/iap-verify` asks Apple's server and credits once
(`internal_credit_store_purchase()`, `docs/ECONOMY.md` "In-app purchases"). `coin_packages.store_product_id`
maps each package to an App Store product id.

**Fixed 23 Dec 2026** (iPhone hides packs with no App Store product). Earlier finding: `src/app/wallet.tsx` (`storePkg()`, ~line 128) only offers the native IAP
price when the package's `store_product_id` has a price Apple actually returned
(`store.prices[id]`); otherwise it falls back to opening Stripe Checkout in-app (`Linking`/in-app
browser, same code path used on web). `docs/ECONOMY.md` confirms the current Pakistan packs
(100/200/400/... diamonds, updated 16 Dec 2026) don't yet have matching App Store Connect products
registered, so until the owner creates them, these packages fall back to in-app Stripe — unlocking
in-app currency outside IAP. **Action:** create matching App Store Connect products for every
active `coin_packages` row before the next iOS submission, or hide any package without a registered
product id from the iOS build entirely (never silently fall back to Stripe inside the iOS app).

**Also applies:** VIP membership (not yet on sale — no client code calls the `vip` Edge Function;
`storeBilling.ts` only handles `type: 'in-app'`, not `'subs'`) — before turning VIP on, it needs
its own native-subscription path (see 3.1.2) or it will repeat the same violation for
subscriptions.

## 3.1.1 / 5.3.3 — the X·Y·Z game and in-app purchase currency

**Requires (5.3.3):** "Apps may not use in-app purchase to purchase credit or currency for use in
conjunction with real money gaming of any kind."

**How Zynalive handles it — fixed, client and server (23 + 28 Dec 2026):** the X·Y·Z mini-game
(`src/lib/xyz.ts`, `src/components/XyzGame.tsx`, `src/components/GameCenterSheet.tsx`, reachable
only from a live room — `src/app/live/[roomId].tsx`, `src/app/party/[roomId].tsx`,
`HostToolsSheet.tsx`, no other route) stakes free, non-withdrawable game points on iOS/Android;
only the web build (not an App Store submission) stakes real `wallets.coin_balance` diamonds, the
same diamonds sold through Apple's in-app purchase, for a 2.9x payout (`docs/ECONOMY.md` "X · Y ·
Z game"). `src/lib/xyz.ts`'s `XYZ_CURRENCY` picks by `Platform.OS`, so the shipped iOS/Android
binary never asks for diamond stakes at all.

That split is also enforced server-side, not just trusted from the client: `public.xyz_bet()`
(`supabase/migrations/20261228120000_xyz_diamonds_web_only.sql`) rejects a `'diamonds'` bet unless
the request's Origin/Referer header matches `zynalive.com` — a real browser on the website always
sends one on a cross-origin fetch; a native app build never does — so a direct API call claiming
to be the iOS app still cannot stake diamonds, closing the gap a client-only restriction would
otherwise leave open (an attacker calling the RPC directly rather than going through the app's
UI). Covered by `supabase/tests/98_xyz_game.sql` ("X · Y · Z game" section).

**Residual risk:** this fixes 5.3.3 for the iOS/Android binaries themselves. A **lawyer** should
still confirm nothing else in the iOS submission implies real-money gaming (store listing copy,
screenshots), and see 5.3.4 below for the web build, which still stakes real diamonds and isn't
covered by this fix.

## 5.3 Gaming, Gambling, and Lotteries

**Requires (5.3.4):** real-money gaming (the guideline's examples: sports betting, poker, casino
games) or lotteries must have the necessary licensing/permissions everywhere the app is used, be
geo-restricted to those locations, and the app must be free on the App Store.

**How Zynalive handles it — not found:** `docs/ECONOMY.md` records that the owner was told
(19 Nov 2026) real-diamond betting "needs a gambling licence on Google Play / App Store and is
illegal in Pakistan, and can get the app removed from the stores," and chose to ship it with real
diamonds anyway. No licence, no geo-restriction, no store disclosure found in the repo.
**Lawyer + risk:** this is the single most likely reason for an App Store rejection or removal of
the whole app, not just the game. Needs a licensing review before any iOS submission that includes
the game.

## 1.2 User-Generated Content

**Requires:** a method to filter objectionable content before it posts, a mechanism to report
content with timely responses, the ability to block abusive users, and published contact
information.

**How Zynalive handles it:**
- Report: `rpc(supabase, 'report_content', { p_target_type, p_target_id, p_reason })` — found in
  `src/app/user/[id].tsx` (profile) and `src/app/live/[roomId].tsx` (room-level, in-stream).
- Block: `rpc(supabase, 'block_user', ...)` in `src/app/user/[id].tsx`; also removes mutual follows.
- Contact: `brand.supportEmail` published in `src/app/privacy.tsx`, `src/app/account-deletion.tsx`.
- Automated filtering: `privacy.tsx` states "AI moderation of chat"; this is the Python AI worker
  per `docs/ARCHITECTURE.md` — confirm it runs pre-post (filtering) and not only post-hoc flagging.

**Gap:** the report RPC found covers a user profile and a whole room, not an individual chat
message or a single gift/comment. Apple reviewers for live-streaming apps commonly test reporting a
specific chat message and a specific viewer inside a live room. **Action:** confirm (or add) a
per-message report affordance in the live chat UI in `src/app/live/[roomId].tsx` and
`src/app/party/[roomId].tsx` if missing.

**Gap — enforcement is reactive, not gating:** `profiles.status` (`active | restricted | banned`)
is checked per-action by server RPCs (`docs/SECURITY.md`), but there is no login-time ban/appeal
screen — a banned user can still open the app and browse read-only surfaces. Apple expects
visible, consistent enforcement once content/users are reported. **Action:** low cost, moderate
benefit: add a sign-in-time gate for `banned` status (parallel to the existing `/onboarding` gate
pattern in `src/app/_layout.tsx`).

## 4.7 (only if the game loads as embedded HTML5/JS)

Check whether `GameCenterSheet`/`XyzGame` render as native React Native views or load embedded
HTML5/JS. If native, 4.7 doesn't apply — 3.1/5.3 above cover it fully. If HTML5-embedded, 4.7.1 and
4.7.5 (age-restriction mechanism for software that exceeds the app's age rating) apply
additionally. Not confirmed either way yet.

## 5.1.1 Data Collection and Storage, incl. (v) Account Sign-In

**Requires (v):** apps with account creation must offer account deletion within the app; apps
using third-party sign-in must include an in-app mechanism to revoke those credentials and disable
data access.

**How Zynalive handles it:** in-app deletion exists — `src/app/delete-account.tsx` ("Me → Settings
→ Delete account", type DELETE to confirm) calls `deleteAccount()` → `supabase/functions/delete-account`
→ `internal_delete_account()` (anonymizes, keeps only what law requires) then deletes the Clerk
user. Matches `src/app/account-deletion.tsx` (the public page Apple's review and App Store Connect
metadata can link to).

**Gap:** `delete-account/index.ts` deletes the Clerk user but no explicit revocation of Sign in
with Apple tokens via Apple's own revocation endpoint was found. Deleting the Clerk user record may
not itself call Apple's `/auth/revoke`. **Action:** confirm with whoever owns Clerk/Apple sign-in
whether Clerk forwards revocation on user deletion for Apple OAuth connections; if not, add an
explicit call before/with the Clerk delete, since 5.1.1(v) names this specifically.

**Privacy policy:** `src/app/privacy.tsx` is in-app and discloses data collected, third parties
(Clerk, Supabase, LiveKit, Stripe, Google Play/Apple, Didit, Anthropic for AI moderation, PostHog,
Sentry, Resend, Upstash, Pinecone, Expo, Vercel), retention periods and deletion rights — covers
5.1.1(i) and 5.1.2(i)'s disclosure requirements including the newer "third-party AI" disclosure
line. Owner must confirm the App Store Connect "Privacy" nutrition-label (App Privacy details)
matches what's actually collected — that's a Console entry, not code; not reviewable from the repo.

## Open items, ranked by rejection/removal risk

1. **Coin packages with no registered App Store product** (3.1.1) — the iPhone app now hides them
   instead of falling back to Stripe (`src/app/wallet.tsx`). Register the products so they can be sold.
2. **Per-message/per-viewer report granularity in live chat** unconfirmed (1.2) — verify or add.
3. **No login-time ban/appeal gate** (1.2 enforcement expectation) — moderate.
4. **Apple token revocation on account deletion** unconfirmed (5.1.1(v)) — verify with Clerk.
5. **VIP native-subscription path doesn't exist yet** — fine while off sale; must be built (3.1.2)
   before VIP goes live on iOS.
6. **App Privacy label (App Store Connect) accuracy** — owner must confirm, not visible from repo.

**Fixed (23 + 28 Dec 2026):** X·Y·Z real-money game with IAP-bought currency (5.3.3, 5.3.4) — the
iOS/Android build now stakes free, non-withdrawable game points instead of diamonds (`XYZ_CURRENCY`
in `src/lib/xyz.ts`), and `public.xyz_bet()` rejects a diamond stake server-side unless the request
carries a `zynalive.com` Origin/Referer, so the restriction isn't only client-side. Only the web
build keeps real-diamond staking, which isn't an App Store submission. A **lawyer** should still
confirm this is enough and that nothing else in the iOS binary implies real-money gaming (store
listing copy, screenshots).
