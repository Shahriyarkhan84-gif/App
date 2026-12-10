# API

## Edge functions (`supabase/functions/`)

- `admin-reset-password` (POST `{ user_id }`, platform admins only): sets a new temporary password in Clerk for a **staff** account (agency, reseller, super admin; never the owner or yourself), signs them out everywhere, returns `{ password, name }` once. Checks and audit in `internal_staff_password_reset` (service role). Errors: `forbidden`, `not_staff`, `not_yourself`, `not_found`, `auth_provider_error`. Rate limit 10/h per admin.

All return `{ error: { code, message } }` on failure. User-facing functions require
`Authorization: Bearer <Clerk session JWT>`.

| Function | Body | Returns | Notes |
|---|---|---|---|
| `livekit-token` | `{ roomId, as: 'viewer' \| 'host' \| 'guest' }` | `{ token, url }` | 2h token; hosts publish in their own room only; a seated guest publishes (mic in voice parties, camera+mic in video parties and as the one guest of a solo live); viewers subscribe-only; bans enforced. 30/min. |
| `smart-search` | `{ q }` (2–100 chars, any language) or `{ similarTo: roomId }`, optional `limit` (≤50) | `{ results: [{ id, score }] }` | Live rooms by meaning from Pinecone; the app loads the rooms through RLS. `503 not_configured` without `PINECONE_API_KEY`. 30/min. |
| `payouts-send` | none. Database: header `x-payout-secret: <private.payout_config.secret>`; app: signed-in host (their own payouts only, 3/min) | `{ sent, failed }` or `{ reason: 'no_provider' }` | Sends automatic host payouts through the provider named by `PAYOUT_PROVIDER` (`_shared/payouts.ts`; none connected yet). Takes the queue from `internal_claim_payouts`, records each answer with `internal_payout_result` (paid · retry · handed to the owner). The Earnings screen calls it when a payout is still waiting. |
| `recharge` | `{ action: 'lookup', id, agency? }` · `{ action: 'checkout', id, packageId, agency? }` (no sign-in; `id` = 8-digit Zynalive ID, `agency` = agency code) | lookup: `{ name, avatar_url, user_number, agency, packages }` · checkout: `{ url }` | Web recharge link (zynalive.com/recharge). Rate-limited per visitor (lookup 15 / checkout 10 per 10 min). 404 `user_not_found`, 403 `under_18`, 400 `invalid_agency_code`, `invalid_package`. Credited by the Stripe webhook like every card payment. |
| `push-send` | `{ kind: 'notification' \| 'direct_message' \| 'live', id }`, `Authorization: Bearer <private.push_config.secret>` | `{ sent, removed }` | Called only by the database (pg_net). Gets the messages from `internal_push_messages`, sends them through the Expo push service in batches of 100, removes `DeviceNotRegistered` tokens. |
| `iap-verify` | `{ platform: 'android' \| 'ios', productId, purchaseToken? (Play), transactionId? (Apple) }` | `{ status: 'credited', newlyCredited, coins, balance }` · 202 `{ status: 'pending' }` | Asks Google (Play Developer API) or Apple (App Store Server API) about the purchase; credits only a paid purchase tagged with this account (`obfuscatedAccountId` / `appAccountToken`, see `_shared/stores.ts`), then consumes it on Play. 20/min. 400 `invalid_purchase`, `purchase_not_paid`, `test_purchase`; 403 `purchase_not_yours`. Repeat calls return `credited` without crediting again. |
| `store-notifications` | Apple: `{ signedPayload }` (App Store Server Notifications v2). Google: Pub/Sub push `{ message: { data } }` with `?token=STORE_NOTIFY_TOKEN` | `{ ok }` | Refunds: confirms a REFUND with Apple / a voided order with Google, then `internal_refund_payment`. Other notifications are ignored. |
| `coins-checkout` | `{ packageId, returnTo? }` | `{ url }` | Checkout session; price from `coin_packages`. `url` is Zynalive's own page (zynalive.com/pay#…) when `STRIPE_PUBLISHABLE_KEY` is set, otherwise Stripe's hosted page. 5/min. A retry within 30 min returns the same Stripe page. 409 `payment_processing` (already paid, being credited), 409 `checkout_in_progress` (started elsewhere). |
| `stripe-webhook` | Stripe event | — | Signature-verified; credits coins, closes expired/failed checkouts, refunds, disputes. |
| `payments-reconcile` | `{}` | `{ credited, failed, pending }` | Signed-in buyer's open payments checked with Stripe directly and credited/closed with the same RPCs as the webhook (safety net for a late or missed webhook). Called by the Wallet. 10/min. |
| `apk-publish` | GET or POST, no input | `{ status: 'started' \| 'in_progress' \| 'up_to_date', ... }` | Copies the EAS APK named by `platform_settings.android_apk.source` (must be an `https://expo.dev/artifacts/eas/….apk` link) into the public `downloads` bucket (`android/zynalive.apk` + `android/latest.json`) for zynalive.com/download. Callers can only trigger the copy an owner chose; does nothing once done. Public. |
| `livekit-enforce` | `{ roomId, userId }` | `{ ok: true }` (always the same, so it can't reveal who is kicked or muted) | Applies a room decision to LiveKit now (`_shared/livekit_enforce.ts`): room no longer live (ended, host banned) → close the LiveKit room; active kick/block → disconnect; no seat or muted → no publishing. `livekit-webhook` applies the same check to every join, so an old token can't be reused. Only takes access away, from database state, so any signed-in caller is safe. Called after `room_moderate` / `remove_from_seat`. 30/min. |
| `pay-session` | `{ cs }` (Checkout client secret) | `{ pk }` | zynalive.com/pay asks it for the Stripe publishable key; answered only for a pending session Zynalive created, so the page can't be used with someone else's Stripe session. Public, 30/min per IP. |
| `config-status` | GET | `{ features: { <name>: { ready, missing[] } }, stripe_mode, site_url }` | Setup check: which secrets are set (names and yes/no only, never values). Public. |
| `livekit-webhook` | LiveKit event | — | Viewer counts, viewer records, stream end; with `media.record_live` on, starts participant egress when the host joins and files `egress_ended` recordings into the media pipeline. |
| `live-record` | `{ on: boolean }` | `{ recording }` | Host tools → Recorder: starts or stops a participant egress of the caller's own live into the uploads bucket (then the media pipeline, as a replay). Only the live host; needs the `STORAGE_S3_*` secrets (`not_configured` otherwise). 10/min. |
| `clerk-webhook` | Svix event | — | Profile sync + welcome email. Never sets roles. |
| `delete-account` | `{}` | `{ deleted }` | Deletes the signed-in account: `internal_delete_account()` then the Clerk user. `withdrawal_pending` (409) if a payout is in progress. 3/hour. |
| `host-application` | multipart: `full_name`, `phone`, `cnic`, `agency_code`, files `cnic_front`, `cnic_back`, `selfie` | `{ id, status, reasons }` | Didit ID verification + face match; photos not stored. 5/day. |
| `didit-session` | `{ returnTo?, language? }` | `{ url }` | Hosts only; starts Didit ID + selfie verification. 5/hour. |
| `didit-webhook` | Didit event | — | Signature-verified; re-reads the decision from Didit, then updates `hosts.verification_status`. |
| `vip` | `{ action: 'checkout', tier: 'vip' \| 'super' \| 'diamond', returnTo }` or `{ action: 'portal', returnTo }` | `{ url }` | Hosted Stripe subscription Checkout at the `vip_plans` price (`vip_not_on_sale`, `already_member`), or the Stripe Customer Portal (`not_a_member`). The membership is written only by `stripe-webhook` (`customer.subscription.*`). 5/min, fails closed. |

## Postgres RPCs (call with `supabase.rpc(name, args)`)

- `xyz_state()` → the current X · Y · Z round: times, phase (`pick`/`result`), points on each seat (people only), your bet, Zyna AI's seat, your game points, your last settled bet, the last 10 results, and the 9 cards + hand names + winner only once bets have closed. Creates the round, settles finished ones and gives the daily top-up as side effects. Signed-in users only.
- `xyz_bet(p_seat 'X'|'Y'|'Z', p_amount 100|1000|10000|100000)` → stake game points on a seat for the current round (tap again to add); returns your points left. Errors: `round_closed`, `one_seat_per_round`, `bet_limit` (100,000 a round), `insufficient_points`, `invalid_seat`, `invalid_amount`, `account_restricted`.

| Area | RPCs |
|---|---|
| Profile | `ensure_profile(p_display_name?, p_region?)`, `become_host`; owner only: `set_profile_verified(p_user, p_verified)` (owner's blue tick `owner_verified_at`, separate from the Didit host verification `verified_at`; both show the same blue tick; removing it also unpins), `set_profile_pinned(p_user, p_pinned, p_position?)` (owner-verified accounts only, max 20 shown → `not_verified` / `pin_limit`; order is `p_position`, then pin time) |
| Live | `set_party_layout(p_layout)` (host only; voice party seats `spotlight` or `round`; else `invalid_layout` / `not_a_host`), `set_room_cover(p_path)` (file in `covers/<user id>/`), `go_live(p_title, p_category)` (needs a cover → else `cover_required`), `end_live()` |
| Media | `create_media_upload(p_title, p_extension, p_description?, p_visibility?)` → asset with fixed `source_path` (upload the file to `uploads/<source_path>`), `submit_media_upload(p_asset_id)`, `update_media(p_asset_id, p_title, p_description, p_visibility)`, `remove_media(p_asset_id, p_reason?)` (owner, or admin takedown), `get_media(p_asset_id)` (also unlisted), `record_media_view(p_asset_id)`. Playback: `<media.media_base>/<playback_path>` (HLS master, VIDEO-RANGE tagged, subtitle tracks). |
| Regions & events | `my_region()`, `event_leaderboard(p_event_id, p_role: host/gifter, p_limit?)`; admins: `upsert_event(p_id?, p_title, p_description, p_kind: gifting/pk_battle, p_region?, p_starts_at, p_ends_at, p_gift_ids?, p_rewards, p_publish)`, `cancel_event(p_id)`, `finalize_event(p_id)` |
| PK battles | `invite_pk_battle(p_target_room_id)`, `respond_pk_battle(p_battle_id, p_accept)` (challenged host: accept/decline; challenger: cancel with `p_accept=false`), `end_pk_battle(p_battle_id)` (either host any time, anyone once the clock runs out) |
| Blocks & payouts | `block_user(p_user)` / `unblock_user(p_user)` (also removes follows both ways), `my_withdrawable_coins()` (balance plus unfolded gift tallies, minus gifts still on hold), `settle_my_earnings()` (folds the caller's pending gift tallies so `creator_earnings` is exact; the Earnings screen calls it first) |
| Room moderation | `room_moderate(p_room, p_target, p_action, p_minutes)` (`mute/kick/block/unmute/unblock`), `set_room_admin(p_user, p_enabled)` |
| Chat & social | `send_chat_message(p_room, p_body)`, `send_direct_message(p_recipient, p_body)`, `request_translation(p_message_id, p_language)`, `report_content(p_target_type, p_target_id, p_reason)`, `create_support_ticket(p_subject, p_body)` |
| Economy | `buy_frame(p_frame_id, p_idempotency_key)` → `frame_purchases` row (price from `frame_catalog`; `svip_required` below the frame's `min_svip`), `my_svip()` → `{level, sent, next_at, levels}`, `svip_level(p_user)` → 0–7, `my_vip()` → `{level, expires_at, shop:{plans, prices, min_wealth}, wealth_level, max_buyable, sent, recharged}`, `buy_vip(p_level, p_months, p_idempotency_key)` → `vip_purchases` row (`not_on_sale` until priced, `wealth_level_required` below the step), `vip_level(p_user)` → 0–7, `equip_frame(p_frame_id \| null)`, `send_gift(p_room_id, p_gift_id, p_quantity, p_idempotency_key)`, `request_refund(p_payment_id, p_reason)`, `request_withdrawal(p_coins, p_payout_method)` (hosts, and agency owners / the owner for commission beans) |
| Discovery | `get_rankings(p_kind: live/creator/gifter/country, p_period: day/week/month)` (shared cache: 60 s, 15 s for `live`), `host_contributions(p_host, p_period: day/week/month/overall)` → `rank, user_id, display_name, username, avatar_url, user_number, coins, since` |
| Agency portal | `agency_portal(p_agency?)` → `{ agency{id,name,code,status}, role, stats{hosts,verified,live_now,in_review,earnings_lifetime}, hosts[], applications[] }` (money and applicant phones only for admins/managers) (codes are permanent; there is no rotation RPC) |
| Host agency | `join_agency(p_code)` (verified host with no agency joins an active agency by its 4-digit code → `{agency_id, name, joined}`; else `not_a_host`, `invalid_agency_code`, `already_has_agency`), `my_agency()` → `{agency_id, name}` or null |
| GraphQL | `POST {SUPABASE_URL}/graphql/v1` with `apikey` + the Clerk JWT: tables, views and granted functions under RLS (`src/lib/graphql.ts`, GRAPHQL_N8N.md) |
| Privacy | `export_my_data()` → JSON of the caller's own data (3 a day; `rate_limited`) |
| Support & refunds (admin) | `refund_requests_admin(p_status)` → requests with payment and buyer; `answer_support_ticket(p_id, p_reply, p_close)` (`reply_required`) |
| Create an agency | `request_agency(p_name, p_whatsapp, p_city)` (ID verified + 18+; else `id_not_verified`, `under_18`, `age_check_required`, `already_runs_agency`, `agency_request_pending`), `cancel_agency_request()`, `agency_preview(p_code)` → `{name, hosts}` (20 / 10 min) |
| Agency requests (admin) | `agency_requests_admin(p_status)` → list with applicant name, ID, verified/adult; `review_agency_request(p_id, p_approve, p_reason)` → `{status, agency_id, code}`; `set_agency_status(p_agency, 'active'\|'suspended')` |
| Admin catalogue | `admin_coin_packages()`, `admin_upsert_coin_package(p_id, p_name, p_coins, p_price_minor, p_currency, p_region, p_active, p_sort, p_store_product_id)`, `admin_gifts()`, `admin_upsert_gift(p_id, p_name, p_icon, p_coin_price, p_active, p_sort, p_regions)`, `admin_frames()`, `admin_upsert_frame(p_id, p_name, p_style, p_coin_price, p_duration_days, p_active, p_sort)`, `admin_audit_log(p_q, p_before, p_limit)`, `admin_set_word_filter(p_term, p_action)`, `admin_remove_word_filter(p_term)` |
| Admin console | `admin_users(p_q, p_limit)`, `admin_user_detail(p_user)`, `admin_lift_restriction(p_user, p_reason)` (`not_restricted`), `admin_hosts(p_q, p_status)`, `admin_set_host_status(p_user, p_status, p_reason)`, `admin_live_rooms()`, `admin_end_live(p_room, p_reason)` (`not_live`), `admin_payments(p_q, p_status)`; changes need a reason (`reason_required`) |
| Owner/admin | `create_agency_by_user_number(p_name, p_user_number)`, `review_withdrawal`, `mark_withdrawal_paid`, `review_refund`, `apply_moderation_action`, `dismiss_report`, `review_ai_action`, `request_ceo_briefing`, `set_platform_setting`, `set_user_role` (super admin), `create_agency`, `add_agency_member`, `assign_host_to_agency` |
| Service role only | `internal_media_started`, `internal_media_probed`, `internal_media_ready`, `internal_media_failed`, `internal_media_subtitles`, `internal_register_live_recording`, `internal_finalize_due_events`, `internal_create_payment`, `internal_attach_payment_ref`, `internal_credit_payment`, `internal_expire_unstarted_payments`, `internal_refund_payment`, `internal_dispute_payment`, `internal_viewer_event`, `internal_start_host_verification`, `internal_apply_host_verification`, `internal_end_stream_by_livekit_room`, `internal_hide_message`, `internal_ai_moderation`, `internal_execute_ai_action` |

## NestJS API (`apps/api`) — same rules, REST

| Area | Endpoints |
|---|---|
| Regions | `GET /regions`, `GET /regions/me` (JWT) |
| Payments | `GET /payments/packages/mine` (the buyer's region); `POST /payments/checkout` refuses another region's package (`invalid_package`) |
| Media | `GET /media`, `GET /media/mine`, `POST /media/uploads` → `{ asset, uploadUrl, contentType }` (presigned S3 PUT to the fixed key), `POST /media/:id/submit`, `GET /media/:id`, `PUT /media/:id`, `POST /media/:id/remove`, `POST /media/:id/view` |
| Events | `GET /events`, `GET /events/:id/leaderboard?role=host\|gifter&limit=`; admins: `POST /events`, `PUT /events/:id`, `POST /events/:id/cancel`, `POST /events/:id/finalize` |
| Worker (`x-internal-secret`) | `POST /internal/media/:id/{started,probed,ready,failed,subtitles}`, `POST /internal/media/recordings` (IVS Recording End → replay), `POST /internal/events/finalize-due` |

Sign-up (`/auth/register`, `/auth/otp/verify`, `/auth/google`, `/auth/apple`) records `signupCountry` once from `cloudfront-viewer-country` / `cf-ipcountry`, else the optional `region` field.

## Reseller stock (0.13.5)

| RPC | Who | Does |
|---|---|---|
| `add_reseller_stock(p_user_number, p_diamonds, p_pkr_received, p_note)` | owner / platform admin | Adds stock to a reseller (negative takes it back); returns the new stock |
| `reseller_send_diamonds(p_user_number, p_diamonds, p_idempotency_key)` | active reseller | Moves diamonds from stock to a buyer's wallet; returns `{diamonds, stock, recipient}`; a retried key moves nothing twice |
| `my_reseller_stock()` | anyone | The caller's stock and last 50 movements, or null if not a reseller |
| `reseller_stock_list()` | owner / platform admin | Every reseller's stock |

Errors: `not_a_reseller`, `insufficient_stock`, `cannot_send_to_self`, `recipient_restricted`, `invalid_amount`, `user_not_found`.

## Agency diamond balance (0.13.6)

| RPC | Who | Does |
|---|---|---|
| `add_agency_balance(p_agency, p_diamonds, p_pkr_received, p_note)` | owner / platform admin | Tops up an agency's diamond balance (negative takes it back); returns the new balance |
| `agency_send_diamonds(p_agency, p_user_number, p_diamonds, p_idempotency_key)` | the agency's admin or manager | Moves diamonds from the agency balance to a buyer's wallet; returns `{diamonds, balance, recipient}` |
| `agency_balance(p_agency)` | the agency's admin or manager, or the owner | Balance, `can_send`, last 50 movements |
| `agency_commission(p_agency)` | the agency's admin or manager, or the owner | Withdrawal commission in paisa: `earned_minor` (already in the agency owner's Earnings), `pending_minor`, `pkr_per_coin` |
| `agency_stats(p_agency, p_days)` | the agency's admin or manager, or the owner | Agency center Data tab, 1–90 days (UTC): `rate_pct`, `days[]` (`host_beans`, `commission_minor`), `totals` (`host_beans`, `today_host_beans`, `commission_minor`, `cashout_beans`), `hosts` (`new`, `earning`, `live_seconds`) |
| `admin_set_agency_country(p_agency, p_country)` | platform admins | Sets the agency's 2-letter country (null clears) for the owner tag |
| `agency_owner_country(p_user)` | signed-in users | The country of an active agency the user owns, or null |
| `agency_balance_list()` | owner / platform admin | Every agency's balance |

Errors: `forbidden`, `insufficient_balance`, `agency_inactive`, `cannot_send_to_self`, `recipient_restricted`, `invalid_amount`, `user_not_found`.

### `phone-otp` (no JWT)

`send` takes optional `channel: 'sms'`; without it the code goes by WhatsApp first, then SMS. The answer adds `channel` (`whatsapp` | `sms`), the one used.

Phone sign-in with codes sent by Didit. `{ action: 'send', phone }` (E.164) → `{ ok, verification_id }`; Didit texts the code. `{ action: 'verify', phone, code, verification_id? }` → `{ ticket }`, a one-minute Clerk sign-in ticket for the account with that number (created if the number is new); the app redeems it with `signIn.create({ strategy: 'ticket' })`. Errors: `invalid_phone`, `wrong_code`, `code_expired`, `code_declined`, `phone_blocked`, `phone_unavailable`, `rate_limited`, `use_staff_sign_in`, `use_email_sign_in`, `account_restricted`, `auth_provider_error`. Rate-limited per caller (30 / 15 min), per number (5 sends / hour, 10 checks / 15 min).

### `id-sign-in` (no JWT)

Body `{ id, password }` → `{ ticket }`, a 60-second Clerk sign-in token for `signIn.create({ strategy: 'ticket', ticket })`.

Errors: `wrong_id_or_password` 401, `use_staff_sign_in` 403, `use_email_sign_in` 403, `account_restricted` 403, `rate_limited` 429, `auth_provider_error` 502.

## Staff two-step RPCs (0.45.0)

All need a signed-in user. Code checks return `{ ok: true, … }` or `{ ok: false, error: 'wrong_authenticator_code' | 'too_many_attempts' }`.

| RPC | Does |
| --- | --- |
| `staff_totp_status()` | `{ enabled, verified }`: two-step on for this account; this sign-in passed it |
| `staff_totp_begin()` | New authenticator key: `{ secret, uri }` (`otpauth://`). Raises `already_on` when on |
| `staff_totp_confirm(p_code)` | First code turns it on, verifies this sign-in, returns `codes` (10 backup codes, shown once) |
| `staff_totp_verify(p_code)` | Authenticator or backup code verifies this sign-in for 12 hours |
| `staff_totp_new_backup_codes(p_code)` | Replaces the backup codes |
| `staff_totp_disable(p_code)` | Turns it off (authenticator or backup code) |

### `health-check` (no JWT; key header)

`POST /functions/v1/health-check` with `x-health-key` (Vault `health_check_key`). Called by pg_cron every 5 minutes; `?report=weekly` sends the weekly report. Returns `{ ok, checks[], fixes, alert }`. Checks: api, login, live, wallet, chat, storage, payments. Safe fixes: pending card payments older than 15 minutes are settled with what Stripe returns (`internal_credit_payment` / `internal_fail_payment`), and rooms LiveKit already closed are ended (`internal_end_stream_by_livekit_room`). Payments still pending after 2 hours and a database over 400 MB become `ai_actions` proposals (agent `ops`).
