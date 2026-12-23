# Google Play Developer Program Policy — Zynalive compliance

Zynalive is an 18+ live-streaming app (go-live, party rooms, PK battles, real-time chat) with
virtual gifts bought with coins ("Diamonds"), host payouts from diamonds ("Beans"), VIP monthly
subscriptions, and a real-money in-room mini-game (X·Y·Z). This tracks the Google Play policy areas
most relevant to those features. Not a lawyer; items marked **lawyer** need a real one. Policy
summaries below are from Google Help Center pages searched on 23 Dec 2026 — re-check each live page
before relying on exact wording.

## Real-Money Gaming and Gambling policy

**Requires:** real-money gambling/gaming is generally banned on Play except for developers holding
a valid gambling licence for each country/region, with geo-blocking outside licensed areas, age
restriction via Play Console features, and (per a 2024 policy change) a time-limited pilot process
for "other real-money games" outside the licensed gambling categories — comparable regional pilots
have already closed. Simulated/social-casino gambling content is also banned outright.
(support.google.com/googleplay/android-developer/answer/9877032)

**How Zynalive handles it — direct conflict:** the X·Y·Z mini-game (`src/lib/xyz.ts`,
`src/components/XyzGame.tsx`, `src/components/GameCenterSheet.tsx`) is a chance-based game (random
seat pick, 2.9x payout) staking real diamonds bought with real money, with a documented cash-out
route (win diamonds → gift to a host → host withdraws cash, `docs/ECONOMY.md` "X · Y · Z game"). No
licence, no geo-block, no Play Console age-restriction flag found; the game has no platform/region
gate in any of the three files above. If Pakistan (Zynalive's first market) isn't inside whatever
pilot window/category Google currently allows for this kind of game, this is a direct policy
breach today, not a future risk. **Lawyer + action:** remove real-diamond staking from the Android
build, or obtain the licence and geo-restriction Google requires, before any Play Console review or
update submission; the owner was already told this in Nov 2026 (`docs/ECONOMY.md`) and chose to
ship anyway — escalate again.

## User Generated Content policy

**Requires:** clear terms of use, moderation fitting the content type, in-app reporting of users
and content, and a separate in-app blocking function, for apps with publicly accessible UGC (social
apps, live-streaming apps squarely included). (support.google.com/googleplay/android-developer/answer/9876937)

**How Zynalive handles it:**
- Terms: `src/app/terms.tsx` is linked from the sign-in flow (`src/app/(auth)/welcome.tsx`).
- Report: `report_content` RPC in `src/app/user/[id].tsx` (profile) and `src/app/live/[roomId].tsx`
  (room).
- Block: `block_user` RPC in `src/app/user/[id].tsx`, separate from report (matches Google's "keep
  these separate and clearly labeled" guidance).
- AI moderation: `privacy.tsx` names "AI moderation of chat"; the Python AI worker
  (`docs/ARCHITECTURE.md`) is the likely implementation — confirm scope.

**Gap:** same as the Apple doc — found report/block at the profile and room level, not confirmed
per chat-message. **Action:** verify or add per-message reporting in live chat before the next Play
Console UGC review, since Google's enforcement team tests this directly in live-streaming apps.

**Gap — reactive ban enforcement:** `profiles.status` is enforced per-action server-side, with no
login-time gate for `banned` users (same finding as the Apple doc). Google's UGC enforcement
expectation is that reported users face visible, consistent consequences; a banned user who can
still browse read-only screens is a weaker signal than a hard block screen.

## Google Play Billing requirement (parallel to Apple's 3.1.1)

**Requires:** digital goods/currency sold for consumption inside the app must go through Google
Play's billing system, not an app's own payment processor.

**How Zynalive handles it:** `src/lib/storeBilling.ts` (`expo-iap`) + `supabase/functions/iap-verify`
+ `internal_credit_store_purchase()` on Android, same mechanism as iOS — matches the requirement
when it's used.

**Gap — same fallback issue as Apple:** `src/app/wallet.tsx` `storePkg()` falls back to in-app
Stripe checkout whenever a package's `store_product_id` has no price from the store
(`store.prices[id]` empty). Per `docs/ECONOMY.md`, the current Pakistan diamond tiers (100/200/400
diamonds, etc., set 16 Dec 2026) don't yet have matching Play Console products registered, so this
fallback applies to current PK packages on Android too until the owner creates them. **Action:**
identical fix to Apple's — register matching Play Console in-app products for every active
`coin_packages` row, or hide ungated packages from the Android build; don't let the app silently
open Stripe for a digital-currency purchase inside the Play build.

## Financial Services policy / Financial features declaration

**Requires:** every app published on Play must complete the Play Console Financial features
declaration (categories include mobile payments/wallets and money transfer); this is a Console
form, not code. (support.google.com/googleplay/android-developer/answer/9876821)

**How Zynalive handles it:** not reviewable from the repo — this is filled in Play Console by the
owner. **Action — owner must confirm:** the declaration is filed and accurately describes coin
purchases, gifting, VIP, and (separately) host payouts/withdrawals, which function as a creator
payout/marketplace feature (`docs/ECONOMY.md` "Withdrawals": Stripe Global Payouts planned for
Pakistani bank accounts). **Lawyer:** confirm whether host payouts trigger additional Financial
Services policy obligations beyond the declaration (e.g. money-transmission-adjacent disclosure).

## Account deletion (in-app, Google-specific requirement)

**Requires:** apps with account creation must offer account deletion both in-app and via an
external web resource; the Play Console Data safety form must disclose this and link the web
resource. (support.google.com/googleplay/android-developer/answer/13327111)

**How Zynalive handles it — satisfied:**
- In-app: `src/app/delete-account.tsx` ("Me → Settings → Delete account", type DELETE), calling
  `deleteAccount()` → `supabase/functions/delete-account` → `internal_delete_account()`.
- Web: `src/app/account-deletion.tsx` is the public `zynalive.com/account-deletion` page, named in
  its own comment as the Google Play "Delete account URL" field target.
- Both state what's deleted vs retained (financial/moderation records, kept per Pakistani law).

**Gap — minor edge case:** a user flagged `age_check === 'minor'` is trapped on `/onboarding`
(`src/app/_layout.tsx`, `gestureEnabled: false`) with only a "Sign out" button
(`src/app/onboarding.tsx`) — no in-app delete path reachable for them. They can still use the
documented email path on the public `account-deletion.tsx` page, which satisfies Google's "in-app
OR web resource" minimum, but it's worth closing since it's a trivial addition (a Delete account
link next to Sign out on that screen). Low priority.

**Action — owner must confirm:** the Play Console Data safety form actually lists account deletion
as offered and links `zynalive.com/account-deletion`. Not visible from the repo.

## Age-restricted content / Families policy (18+ declaration)

**Requires:** apps with real-money gambling/gaming, dating, or other mature features must be
correctly age-rated and must use Play Console's age-restriction features to block minors from
those features specifically, not just declare a general content rating.

**How Zynalive handles it:** the content rating itself is a Play Console / IARC questionnaire
answer, not code — **owner must confirm** it reflects 18+ content (gifting, live video, real-money
game) accurately. In-app: self-declared DOB gate (`src/app/onboarding.tsx`, `set_birth_date` RPC)
blocks under-18 accounts from going live, gifting, messaging, buying diamonds, and (per
`docs/ECONOMY.md`) the X·Y·Z game itself. This is a reasonable in-app signal but is self-declared,
not verified, for ordinary users (hosts alone go through Didit ID+liveness+face-match per
`docs/HOST_VERIFICATION.md`). **Lawyer:** confirm whether Google's age-restricted-content rules for
a real-money game require stronger-than-self-declared age assurance for that specific feature.

## Open items, ranked by rejection/removal/suspension risk

1. **In-app Stripe fallback bypassing Google Play Billing for current PK coin packages**
   (unregistered `store_product_id`s) — direct Play Billing policy breach while live. Fix: register
   matching Play Console products or hide ungated packages on Android.
2. **Financial features declaration and Data safety form accuracy** — owner must confirm in Play
   Console; can't verify from the repo, but a wrong/missing declaration is a real suspension risk.
3. **Per-message report granularity in live chat** — verify or add.
4. **No login-time ban/appeal gate** — moderate, same as Apple doc.
5. **Minor trapped on onboarding with no in-app delete button** (only "Sign out") — low priority,
   web-deletion path already satisfies the Google minimum.
6. **Age rating / age-restriction flags in Play Console for the 18+ content** — owner must confirm.

**Fixed (23 Dec 2026):** X·Y·Z real-money game with no gambling licence/geo-block (was the highest
risk) — the Android build now stakes free, non-withdrawable game points instead of diamonds
(`XYZ_CURRENCY` in `src/lib/xyz.ts`); only the web build keeps real-diamond staking, which Google
Play doesn't review. A **lawyer** should still confirm this is enough and that the store listing
doesn't otherwise imply real-money gaming.
