# 15 · Payments & subscriptions

**Status: ✅ Disclosures in place; store-billing gap fixed; SVIP in store apps still to build.**

| Product | Where sold | Disclosure |
|---|---|---|
| Diamonds (one-off) | Google Play / App Store in store apps; Stripe on the website and APK; official resellers (website/APK only) | Price in local currency before paying; Terms: no cash value, non-refundable except by law |
| SVIP (monthly subscription) | Stripe on the website and APK only | Under the buy button: price per month, charged now and monthly until cancelled, cancel any time in Manage SVIP, keep it to the end of the paid month, no part-month refunds except by law, link to Terms |
| Paid promotion, frames | Paid with diamonds | Price in diamonds shown before buying |

**Found and fixed:** SVIP opened Stripe card checkout inside every app build. Google Play and Apple require their own billing for digital subscriptions in store apps. The buy button now works only where outside payments are allowed (`canPayOutsideStore` in `src/lib/env.ts`, same rule as resellers); store apps show "not available in this app yet" (no link to outside payment, which Apple also forbids). Existing members can still manage their subscription.

Renewal and cancellation: Stripe Billing renews monthly; cancellation through the Stripe Customer Portal (Manage SVIP) takes effect at period end; the webhook syncs status (`internal_set_vip`). Refunds follow store or Stripe rules plus local consumer law.

Owner actions:
- Before selling SVIP: set prices (Admin), turn on the Stripe Customer Portal and the `customer.subscription.*` webhook events, and run `vip_membership.sql`.
- To sell SVIP in store apps: create Google Play and App Store subscriptions and connect them like diamond purchases (`iap-verify`).
- Tested: price shown before pay, renewal date shown for members, cancel link (`Manage SVIP`).
