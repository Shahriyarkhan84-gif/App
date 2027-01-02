# Economy

## Names people see

The database calls the two units **coins** (bought, sent as gifts: `coin_balance`, `coin_price`,
`gift_coins`) and **diamonds** (the host's share, withdrawable: `earnings`). The app shows each
brand's own names from `brand.json` → `units` (helpers `U` and `units()` in `src/lib/brand.ts`):

| Database | Zynalive shows | Icon |
|---|---|---|
| coins (viewers buy and send) | **Diamonds** | blue diamond (`Coin` in `ui.tsx`) |
| diamonds (hosts earn and withdraw) | **Beans** | golden bean (`Bean` in `ui.tsx`) |

Server notification texts still say coins/diamonds; the app swaps the words when showing them.

The earned VIP levels (V1–V6) were removed on 6 Nov 2026. The **VIP membership** (monthly tiers VIP / Super VIP / Diamond VIP, Figma "SVIP & VIP"; called SVIP until 7 Nov 2026)
is built: `vip` Edge Function (subscription Checkout / Customer Portal), `stripe-webhook` mirrors
`customer.subscription.*` onto `vip_memberships`, prices in `platform_settings.vip_plans` (off sale
until set). VIP never credits coins. The owner should only set prices once VIP perks are live. **Tasks (display only).** Daily tasks count today's
follows, chat messages, gifts and live minutes. Neither pays anything yet: rewards would need server
functions, and diamonds may only come from real payments.

## Money path (purchase)

Implemented in `internal_credit_payment()`; split percentages live in
`platform_settings.purchase_split` (basis points) so they can change without a
deploy. Every allocation is a `platform_ledger` row and they always sum to the
amount paid (tested).

```
User pays 3,000 PKR
 ├─ Agency margin 400 (13.33%)          only when payments.agency_id is set
 └─ Platform 2,600
     ├─ Coin reserve 2,000 (76.92%)     backs the coins in circulation
     └─ Internal allocation 600
         ├─ LiveKit reserve 360 (60%)
         └─ Owner revenue 240 (40%)     (rounding remainders land here)
```

### Stripe Checkout settings (coins-checkout)

- **Zynalive's own payment page** (`public/pay/index.html` → zynalive.com/pay): with the
  `STRIPE_PUBLISHABLE_KEY` secret set (same test/live mode as the secret key), `coins-checkout`
  creates the session in Elements mode (`ui_mode: 'elements'`, API `2026-08-26.dahlia`, buyer's
  profile email as `customer_email`) and returns `zynalive.com/pay#cs=…&pk=…&ret=…&back=…`. The
  page loads Stripe.js from js.stripe.com, shows the package and total from the session and Stripe's
  Payment Element (card details go straight to Stripe), and confirms the session. Everything is in
  the URL fragment (never sent to a server) and removed from the address bar on load; it only
  returns to Zynalive addresses. The web app and the Android app open it the same way they opened
  Stripe's page, and crediting is unchanged (webhook / reconciliation on the same Checkout session).
  Without the publishable key, buyers get Stripe's hosted page as before.
- Payment methods chosen by Stripe from the Dashboard settings (cards, Link
  and others; no hard-coded list), **Adaptive Pricing** on (buyers abroad see a local-currency
  price; `amount_total`/`currency` on the session stay in the package currency, so the webhook's
  amount check still holds — Stripe API 2025-03-31 and later).
- Sessions expire 62 minutes after their payment row was created; `checkout.session.expired` and
  `checkout.session.async_payment_failed` close the pending payment as `failed`
  (`internal_fail_payment`, `20261013010000_payment_expired.sql`). A paid payment is never changed.
- Each checkout is created with an idempotency key (`checkout:<payment id>`), so a retried request
  can't open a second Stripe session for the same payment.
- **No double payments on retries** (`20261015010000_checkout_reuse.sql`): `internal_create_payment`
  takes a per-buyer lock and returns the buyer's existing pending payment for the same package if
  it is under 30 minutes old, instead of a new one. `coins-checkout` then hands back that payment's
  open Stripe page. If that page was already paid but the webhook hasn't credited it yet, it
  answers 409 `payment_processing` (never a second page); if it expired unpaid, the payment is
  closed `failed` and a fresh one starts. A dropped connection, double tap or app restart therefore
  always lands on the same Stripe page, and the webhook credits each payment once.
- **Reconciliation** (`payments-reconcile`, `20261017010000_payment_reconcile.sql`): coins don't
  depend on the webhook alone. When the buyer opens the Wallet (and after returning from Stripe) the
  server asks Stripe about their open payments and applies the same rule as the webhook
  (`_shared/payments.ts`): paid → `internal_credit_payment` (amount-checked, credits once, so a webhook
  arriving later changes nothing), expired → `internal_fail_payment`. Payments whose Stripe page was
  never created are closed after 2 hours (`internal_expire_unstarted_payments`).

### Stripe plan (from Stripe's implementation planner, 2026-10-12)

Business: US company, Stripe only. Next steps, in order:
1. **Coins** (done): hosted Checkout + Link + dynamic payment methods + Adaptive Pricing.
2. **VIP membership** (Billing, to build): one flat monthly price paid up front through hosted
   Checkout (`mode: subscription`), the Stripe Customer Portal for cancel / card changes, Smart
   Retries and failed-payment emails on (Dashboard → Billing → Revenue recovery).
3. **Host payouts** (to build): Zynalive is a marketplace and the platform owns pricing and losses.
   Hosts in Pakistan can't be paid through Connect cross-border payouts (US/UK/EEA/CA/CH only); Stripe
   **Global Payouts** reaches Pakistani bank accounts (`pk_bank_account`) from a US platform.
4. **Tax**: free threshold monitoring (product tax category + head-office address in the Dashboard).

## Gift engine (coins)

`send_gift()` splits `coins_total` using `platform_settings.gift_split`:

| Share | % | Goes to |
|---|---|---|
| Host | 90 | `creator_earnings.balance` (+ `earning_entries`) |
| Stream | 5 | `streams.pool_coins` (plus rounding remainder) |
| Owner | 5 | `platform_ledger` bucket `gift_owner_share` |

Hot rows: the host's share, the stream totals, PK scores and event scores are first written to
`private.gift_tallies` (append-only, so simultaneous gifts to one host never wait on each other) and
then folded into `creator_earnings` / `streams` / `pk_battles` / `event_scores` by whichever gift
gets the row with `SKIP LOCKED`. Withdrawals, chargeback clawbacks, ending a stream or a PK battle,
and finalizing an event fold the pending tallies exactly first; screens may trail by the gifts in
flight (the Earnings screen calls `settle_my_earnings()` first). See `docs/LOAD_TEST.md`.

Guarantees (all covered by `supabase/tests/10_must_pass.sql`):

- The sender's wallet row is locked (`FOR UPDATE`) for the whole transaction.
- `(sender_id, idempotency_key)` is unique; a retry returns the original gift
  and charges nothing. 8 parallel identical requests charge exactly once.
- `wallets.coin_balance >= 0` is a CHECK constraint — overdraw is impossible.
- Frozen wallets (open chargeback) cannot spend.
- The client supplies only room, gift id, quantity (1–999) and the key; price
  comes from `gift_catalog`.

## Wealth and Host levels

- Wealth level: diamonds a user spent on gifts. Host level: diamonds a user received in gifts. Read with `my_levels()`; nothing is credited or spent by levels.
- Curve in `platform_settings.levels`: level L starts at base × (L−1)^2.5, 50 levels; wealth base 50, host base 100 (proposed 13 Nov, owner to approve).

## Profile frames (coin shop)

Users buy profile frames with coins; the frame shows around their photo on Me and their public
profile. `buy_frame(frame_id, idempotency_key)`:

- price and duration come from `frame_catalog` (never from the app); `duration_days` null = permanent,
  otherwise each purchase adds that many days to the time left (renew);
- locks the buyer's wallet, dedupes on `(user_id, idempotency_key)` (a retry returns the first
  purchase and charges nothing), refuses restricted accounts, frozen wallets, unknown/inactive frames,
  re-buying a permanent frame and short balances;
- one transaction: `frame_purchases` row, `coin_transactions` (`kind = 'frame_purchase'`),
  `user_frames` ownership, and the coins booked to `platform_ledger` bucket `frame_sales` (100% owner
  revenue; hosts get nothing from frame sales).

`equip_frame(frame_id | null)` wears an owned, unexpired frame (or takes it off); `profiles.active_frame_id`
has no client write grant. Clients can only read the catalog and ownership. Covered in `10_must_pass.sql`.
Frames aren't refundable; if coins used for a frame are charged back, the normal chargeback path
records the shortfall and flags the account.

## Recharge link and agency resellers

- `zynalive.com/recharge` sells the same region packages by card for any Zynalive ID (the recipient's region decides the packages and prices).
- An agency's link (`?a=<agency code>`, shown in the Agency portal) puts the agency on the payment, so the purchase split records its margin (`agency_margin` bucket, `purchase_split.agency_margin_bps`, 13.33% today) before the platform's share. How that margin is paid out to agencies is still a manual step.
- **JazzCash / Easypaisa: through official resellers** (no JazzCash/Easypaisa integration). The Wallet
  shows "Pay with JazzCash or Easypaisa · 30% off", which lists the owner's official resellers
  (`public.resellers`, read with `list_resellers()`, managed in Admin → Resellers). Users message a
  reseller on WhatsApp, pay them, and the reseller sends the diamonds from their **reseller stock**.
- **Agency diamond balance** (`agencies.diamond_balance`, `agency_balance_entries`): the same model for a whole
  agency. The owner tops it up with `add_agency_balance(agency, diamonds, pkr_received)` (Admin → Agencies), and
  the agency's admins and managers (not agents) send to buyers' IDs from the Agency portal with
  `agency_send_diamonds` (one send per key, never more than the balance, not while the agency is suspended). The
  buyer gets a `coin_transactions` row of kind `agency` and a notification naming the agency.
- **Reseller stock** (`resellers.stock`, `reseller_stock_entries`): the owner sells diamonds to a reseller or agency
  at a wholesale price (Rs 3,000 per 100,000 today) and records it with `add_reseller_stock(user_number, diamonds,
  pkr_received)` (Admin → Resellers → Add stock; a negative amount takes stock back). The reseller sends diamonds to a
  buyer's Zynalive ID from **Me → Reseller center** (`reseller_send_diamonds`, one send per idempotency key, never more
  than the stock, only while the listing is active). The buyer gets an ordinary `coin_transactions` row of kind
  `reseller`. This is the one way diamonds reach a wallet without a payment provider: the owner creates the stock
  (recorded with the rupees received and audited), and resellers only move it.
  Hidden in Google Play / App Store builds (`EXPO_PUBLIC_DISTRIBUTION=store`, the `production`
  update channel, and every iPhone build), whose rules forbid
  pointing buyers to other ways to pay; shown on the website and in the downloadable APK.

## In-app purchases (Google Play, App Store)

- Inside the Android and iPhone apps, diamonds are sold through Google Play Billing and the App Store (store rules); the website keeps Stripe. Same packages, matched by `coin_packages.store_product_id` (`zynalive_diamonds_140`, `_350`, `_700`, `_2000`, `_7000`); the store sets each country's price.
- The app tags each purchase with the buyer's account. `iap-verify` asks Google or Apple, and `internal_credit_store_purchase()` credits once per purchase. A purchase can't be credited to another account.
- Ledger: the store's fee first (`store_fee`, `platform_settings.store_fees`, 15%), then coin reserve / LiveKit / owner revenue as for card purchases (no agency margin). The amount recorded is the buyer's region package price; the store's local price can differ slightly.
- Refunds: `store-notifications` confirms the refund with the store, then `internal_refund_payment` takes the diamonds back (shortfall rules as for card refunds). Unconsumed Play purchases are auto-refunded by Google after 3 days, so `iap-verify` consumes right after crediting.

## Live promotion (not offered in the app)

- Removed from the host tools in 0.10.5: the app has no Promote button. The server function below
  stays so it can come back without a database change; no one can buy a promotion from the app.
- A live host spends diamonds to be shown first in Discover → Popular for 10, 30 or 60 minutes.
- Price: `platform_settings.promotion.coins_per_10_min` (default 100), so 100 / 300 / 600 diamonds.
- `promote_live(minutes, idempotency_key)` in one transaction: wallet lock, `live_promotions` row,
  `coin_transactions` (`kind = 'promotion'`), `rooms.promoted_until` extended, and
  `platform_ledger` (`promotion_sales`). One charge per idempotency key; restricted accounts and
  frozen wallets are refused. Ending the live clears the promotion.
- Promotion diamonds are platform revenue (no host or agency share).

## Withdrawals

`request_withdrawal(coins, payout_method)` moves coins from
`creator_earnings.balance` to `held`; owners approve (held → paid out) or reject
(held → back to balance; also possible after approval if the payout failed);
`mark_withdrawal_paid` records the payout reference and notifies the host.
`my_withdrawable_coins()` shows hosts what they can withdraw now (gifts newer than
`withdrawal.hold_days` stay on hold).

**Automatic payouts** (`20261030040000_auto_payouts.sql`, off until a payout provider is connected):
a withdrawal is approved and sent with no owner when it is at most `payouts.max_auto_pkr`
(Rs 25,000), keeps the host within `payouts.daily_auto_pkr` (Rs 100,000 per 24 h), goes to an
account that was already paid once, the host has no `account_review` in the last 30 days and their
wallet isn't frozen. Anything else waits for the owner as before. `payouts-send` asks the provider;
a temporary failure is retried (up to `max_attempts`), a refusal or repeated failure goes to the
owner (Retry payout, or reject / pay by hand if the provider never got it). A payout stuck
in 'sending' after the last try, or one queued while no provider is connected, also goes to the owner. Hosts see "Sending",
then "Paid".

**Live rates (`value_pkr_per_coin` and `agency_pkr_per_coin` updated 2027-01-02 by the owner;
`pkr_per_coin` unchanged since 2026-12-28):** `gift_split` is
100 / 0 / 0, so every gifted diamond becomes one bean for the host, and the stream pool and owner
share get nothing at gift time. `withdrawal.value_pkr_per_coin` = 2.0 (1,000 beans are worth Rs
2,000 — this is the withdrawal-side display/fee value, still a separate setting from what users
pay to buy diamonds in `coin_packages`) and `withdrawal.pkr_per_coin` = 1.5
(the host is paid Rs 1,500 for them, 75%), so the platform's fee is Rs 500 per 1,000 beans (25%),
down from Rs 1,000 (40%).
`pkr_per_coin` is always the rate actually paid: `request_withdrawal` and automatic payouts use it.
`value_pkr_per_coin` is optional and only for display: Earnings shows value, fee and "you get";
Admin → Settings edits both. Minimum withdrawal is 625 beans (Rs 1,000).

**Agency commission and owner share (2026-11-01, rates updated 2027-01-02):** of the
Rs 500 fee per 1,000 beans, Rs 100 goes to the host's agency (`withdrawal.agency_pkr_per_coin` =
0.1, 5%) and Rs 400 to the owner (`withdrawal.owner_user_id`, 20%) — the owner's rate is always
`value_pkr_per_coin − pkr_per_coin − agency_pkr_per_coin` (flat Rs 0.4/diamond), whether or not the
host has an active agency. This replaced the older rule where a host with no agency sent the owner
the whole fee: now that unclaimed agency slice (Rs 100 per 1,000 beans) simply isn't credited to
anyone when there's no agency to take it. `request_withdrawal` records both on the
withdrawal (`agency_id`, `agency_amount_minor`, `owner_amount_minor`). When the withdrawal is
**paid** (by hand or automatically), a trigger adds each share to the agency owner's and the
owner's Earnings **as beans at the host rate** (Rs 100 ÷ 1.5 = 66 beans, Rs 400 ÷ 1.5 = 266 beans,
per 1,000 beans withdrawn). A rejected withdrawal earns nothing.

They withdraw these beans like hosts, from the Earnings screen. Commission beans are tracked apart
(`creator_earnings.commission_balance`, spent first): withdrawing them creates no further agency or
owner share (so no money is counted twice). Everyone must be verified with Didit to cash out (agency
owners and the owner too); shares collect in Earnings until then. Earnings no longer need a
host row, so an agency owner who doesn't host still has Earnings.

```
1,000 beans withdrawn by a host (worth Rs 2,000)
 ├─ Host      Rs 1,500   paid out (75%)
 ├─ Agency    Rs   100   → 66 beans in the agency owner's Earnings (only with an active agency, 5%)
 └─ Owner     Rs   400   → 266 beans in the owner's Earnings (not credited to anyone extra with no agency, 20%)
```

**Resolved (from the architecture's open question):** the coin → PKR rate that bridges
the gift tree and the PKR revenue tree is a setting
(`platform_settings.withdrawal.pkr_per_coin`, editable in the command center), set by the owner
on 16 Dec 2026 (see "Live rates" above) — withdrawals are enabled. Sanity check used when
choosing it: 3,000 PKR funds a 2,000 PKR coin reserve; a host receives 90% of
gifted coins, so the rate must keep `payouts ≤ coin reserve` for the package
pricing in `coin_packages`.

## Refunds & chargebacks

| Event | Effect |
|---|---|
| User refund request → owner approves a card payment (`refund-send`) | Stripe refunds first (idempotency key `refund:<payment id>`); then the payment → `refunded`, purchased coins reversed (up to current balance) and the request approved. Stripe refuses → nothing changes. The later `charge.refunded` webhook is a no-op. |
| User refund request → owner approves a store purchase (`review_refund`) | Coins reversed and request approved; refund the money in Google Play / App Store. |
| Stripe charged a different amount | Payment → `needs_review`, never credited; owners and super admins notified to refund it in Stripe. |
| Payment closed as `failed`, then Stripe confirms it paid | Credited once with Stripe's matching amount (`payment_recovered` audit). |
| Refund issued directly in Stripe | Webhook → `internal_refund_payment` reverses coins. |
| Dispute opened | Payment → `disputed`; wallet frozen. |
| Dispute won | Payment → `paid`; wallet unfrozen if no other open disputes. |
| Dispute lost | Coins reversed up to balance; platform ledger debited (`chargeback_loss`); account flagged (`account_review`). |

Any shortfall (coins already spent) is recorded as a negative platform-ledger
entry and the account is flagged for review.

**Clawback.** When the reversed coins were already gifted, the hosts' share of the gifts the
buyer sent after the purchase is taken back from their earnings, oldest gift first (coins are
spent oldest first). Each gift records `clawed_coins`, so no gift is clawed twice. This is
deliberately conservative: if the buyer also had older coins, the clawed gifts may have been
paid partly with those. Earnings never go negative: anything a host already withdrew or has
requested flags them (`account_review`) for the owner to check their pending withdrawals.

## Regional pricing

Each region has its own coin packages (`coin_packages.region`): PKR for
Pakistan, INR for India, BDT for Bangladesh and USD for Global (UK, the rest
of the world, and markets not launched yet). A buyer's region is derived from
`profiles.signup_country` — recorded server-side at sign-up and frozen — not
from the editable `profiles.country`. The Wallet shows only the buyer's region (`my_region()`;
Global if unknown). `internal_create_payment()` (and
`PaymentsService.createPayment` in the NestJS API) refuses a package from
another region, so nobody can buy a cheaper market's coins
(`10_must_pass.sql` §4b). Buyers with no recorded sign-up country fall back
to Global pricing. The purchase split above applies per payment in its own
currency; the withdrawal rate (`pkr_per_coin`) is still PKR-only, and
withdrawals are enabled per region (`regions.features.withdrawals`: PK only).

## X · Y · Z game (real diamonds on web, free points on the native app — 23 Dec 2026)

From 19 Nov to 23 Dec 2026 the live-room mini game was played with **real Zynalive diamonds**
(`wallets.coin_balance`) everywhere. Per `docs/APPLE_POLICY.md`/`docs/GOOGLE_POLICY.md`, that broke
App Store 5.3.3/5.3.4 and Google Play's real-money gaming policy (no gambling licence, no
geo-block) with a documented cash-out route (diamonds won can be gifted to hosts, whose earnings
are withdrawable). Since 23 Dec, the currency depends on platform (`XYZ_CURRENCY` in
`src/lib/xyz.ts`, `Platform.OS === 'web' ? 'diamonds' : 'points'`, sent as `xyz_bet`'s `p_currency`):

- **Web** (zynalive.com, not reviewed by either store): unchanged — real diamonds, same mechanics as
  the 19 Nov change below.
- **iOS/Android app** (what gets submitted to Apple/Google): **free game points**
  (`xyz_players.points`), the original 5 Nov 2026 mechanic — can't be bought, gifted, transferred,
  withdrawn or swapped for anything, so no money goes in or comes out. Everyone starts with 50,000
  and tops back up to 50,000 once a day (Pakistan time) if below that.

A round can have both currencies in play at once (`xyz_bets.currency`); each is settled back to its
own balance (diamonds → wallet, points → `xyz_players.points`), never mixed.

Real-diamonds mechanics (web only):
- Stakes: chips of 100, 1K, 10K or 100K diamonds; one seat a round; up to 100,000 a round. The stake leaves the wallet when placed (`coin_transactions.kind = 'game_bet'`).
- Payout: a right pick pays 2.9x the stake (rounded down) back to the wallet (`game_win`), exactly once (settled flag + unique wallet key). Three seats, so players lose about 3% of what they stake over time; the house result per round goes to `platform_ledger` bucket `xyz_net` (diamonds bets only).
- Who can play: active accounts only; under-18s are restricted (and refused again by an age check); frozen wallets can't bet.

Free-points mechanics (native app):
- Same chips, same 2.9x payout, same one-seat-a-round/100,000-cap rules, same active/18+ checks —
  just paid from and back to `xyz_players.points` instead of the wallet, and never ledgered
  (`platform_ledger` only tracks diamonds bets).

Shared, both currencies:
- The server deals and fixes the winner when the round is created; clients can't read the deal before bets close (no table grants).
- Zyna AI's pick follows the owner's fixed pattern A C B B A A B B B B A B A B (A = X, B = Y, C = Z), repeating every 14 rounds (`private.xyz_ai_seat`). It only sets the AI's own pick: the cards and the winner stay random and hidden. Its stake isn't counted in the seat totals, and its badge is no longer shown in the app (owner, 19 Nov). Scripting the winners would be rigging and is not allowed.
- History: the last 20 rounds, newest first, each with your own bet and result.
- Risks that remain on web (told to the owner, 19 Nov): Google Play / App Store real-money gambling rules don't apply there (not a store build), but Pakistani gambling law and the cash-out route still do. A legal review is still recommended before relying on the web/app split alone.

## Event rewards

Engagement events (gifting races, PK battle leagues) only *read* the gift and
battle rows through triggers; they never move coins. Rewards are recorded in
`event_results` and announced to winners. Any coin prize is paid by an owner
through the normal admin path, not by the event system.


## Self-sends (5 Nov 2026)

Resellers (the owner included) may send diamonds from their reseller stock to their own wallet, and an agency's owner (admin) from the agency balance to their own wallet; agency managers may not. Each is recorded like any send (`reseller_stock_entries` / `agency_balance_entries` with recipient = sender, plus a `coin_transactions` credit). Stock or balance the owner adds for free therefore becomes spendable diamonds.

## Pakistan diamond packs (updated 27 Dec 2026)

Rs 2.6 per diamond, with a bulk bonus added as extra diamonds above Rs 10,000 (`20261227220000_pk_recharge_rate_26.sql`, replacing the Rs 2.5 rate from `20261216010000_pk_rates_update.sql`). Same price points and the same 2%/3% bulk-bonus structure; diamond counts recomputed at the new rate. The withdrawal rates below (`pkr_per_coin`, `value_pkr_per_coin`, `agency_pkr_per_coin`) were not changed by this update. Packs from earlier rates are inactive and marked "(retired)".

| Pay (PKR) | Diamonds | Bonus |
|---|---|---|
| 250 | 96 | — |
| 500 | 192 | — |
| 1,000 | 385 | — |
| 2,500 | 962 | — |
| 5,000 | 1,923 | — |
| 10,000 | 3,923 | 2% |
| 20,000 | 7,846 | 2% |
| 30,000 | 11,885 | 3% |
| 40,000 | 15,847 | 3% |
| 50,000 | 19,808 | 3% |
| 75,000 | 29,711 | 3% |
| 100,000 | 39,616 | 3% |
| 200,000 | 79,231 | 3% |
| 300,000 | 118,847 | 3% |
| 400,000 | 158,461 | 3% |

Every tier also gets a `coin_packages.store_product_id` (`zynalive_diamonds_<coins>`, same naming as before) for Google Play / App Store billing. Until the owner creates matching products for the new tiers in Play Console and App Store Connect, those tiers simply have no store price (`store.prices[id]` empty) and fall back to Stripe checkout on the website and Android. The iPhone app hides them (App Store 3.1.1).
