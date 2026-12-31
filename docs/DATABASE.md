# Database

Migrations: `supabase/migrations/` (apply with `npx supabase db push`).
Tests: `supabase/tests/run.sh` (throwaway Postgres; needs `initdb`/`pg_ctl`/`psql`, non-root).

| Migration | Contents |
|---|---|
| `…23000000_drop_mvp_placeholder.sql` | Removes the MVP script's placeholder tables (`users`, `rooms`, `chat_messages`, RLS off) and enums from the live project before the real schema; no-op on fresh databases |
| `…010000_core.sql` | roles, profiles, agencies, agency_members, hosts (Host ID = user's 8-digit ID since `…110000`), rooms, streams, room_admins (max 5), room_bans, viewers, follows, user_blocks, messages, direct_messages, word_filters, notifications, audit_logs, platform_settings |
| `…020000_economy.sql` | wallets, coin_transactions (ledger), gift_catalog, gifts, creator_earnings, earning_entries, platform_ledger, coin_packages, payments, processed_webhook_events, refund_requests, withdrawals + money RPCs + seed catalog/packages |
| `…030000_moderation_ai.sql` | reports, moderation_actions, ai_jobs, ai_reports, ai_actions, message_translations, support_tickets, user_recommendations + social/room/moderation/agency RPCs, rankings |
| `…040000_access.sql` | grants, RLS policies, Realtime publication |
| `…060000_host_verification.sql` | `hosts.verification_status`, `host_verifications`, Didit RPCs; go-live and withdrawals require verification ([HOST_VERIFICATION.md](HOST_VERIFICATION.md)) |
| `…070000_user_number.sql` | `profiles.user_number`: random unique public ID, set by trigger on insert and frozen on update (8 digits since `…100000_user_number_8_digits.sql`) |
| `…080000_verified_badge.sql` | `profiles.verified_at`: set by trigger when host verification is approved (Host badge); the owner's blue tick is the separate `owner_verified_at`, cleared if declined |
| `…090000_account_deletion.sql` | `profiles.deleted_at`, `internal_delete_account()` (service role): removes personal data and social graph, anonymises the profile, keeps money/moderation records |
| `…110000_host_id_equals_user_id.sql` | `hosts.host_code` = `profiles.user_number` (set by trigger, frozen); sequence dropped |
| `…190000_signup_country.sql` | `profiles.signup_country` set once at sign-up (edge header, else device region), frozen, cleared on deletion; `ensure_profile(p_display_name, p_region)` |
| `…180000_host_contributions.sql` | `host_contributions()` — per-host gifter ranking; Overall starts when the host joined hosting |
| `…170000_unique_ids.sql` | user IDs issued under an advisory lock (no duplicate from simultaneous sign-ups); one host row per user. IDs are unique, frozen, never reused |
| `…160000_live_cover.sql` | `covers` storage bucket + per-user folder policies, `set_room_cover()`, `go_live()` requires a cover, `platform_settings.media.covers_base` |
| `…140000_permanent_agency_code.sql` | agency codes frozen after insert (`agency_code_permanent`), `regenerate_agency_code()` dropped, unique `agencies.manager_id` (one agency per owner) |
| `…130000_agency_portal.sql` | `agencies.code` is a random unique **4-digit** code (1000–9999, `private.new_agency_code()`, old `AG-` codes reissued); `agency_portal()`, `regenerate_agency_code()`, `create_agency_by_user_number()` |
| `…120000_host_applications.sql` | `host_applications` (no images, CNIC last 4 only), `internal_submit_host_application()`, `review_host_application()`, `private.ensure_host()` |
| `…050000_hardening.sql` | fixed `search_path` on remaining functions; no anon execute by default (Supabase advisor fixes) |
| `…200000_pk_battles.sql` | `pk_battles` (two rooms, live score, winner), `rooms.current_battle_id`; `invite_pk_battle()`, `respond_pk_battle()`, `end_pk_battle()`; a trigger on `gifts` tallies `score_a`/`score_b` from gifts already sent through `send_gift()` — no changes to the money path itself. Each host still publishes only to their own existing LiveKit room; viewers subscribe to both rooms while a battle is live. |

| `…25010000_media_pipeline.sql` | Upload + HDR pipeline: `media_assets` (probe + HDR metadata, `dynamic_range` sdr/hdr10/hlg, playback/thumbnail paths), `media_renditions` (ladder), `media_views`; private `uploads` bucket (hosts insert only their reserved `<id>/<asset>.<ext>` path) + public `media` bucket; `create_media_upload`, `submit_media_upload`, `update_media`, `remove_media`, `get_media`, `record_media_view`; service role: `internal_media_started/probed/ready/failed`, `internal_register_live_recording`. Every ladder must include an SDR rung. |
| `…25020000_media_subtitles.sql` | `media_subtitles` (per-language WebVTT + HLS playlist, one source track), `media_assets.subtitle_status`; `internal_media_ready` queues `media_subtitles`; `internal_media_subtitles()` |
| `…25030000_regions_events.sql` | `regions` (PK/IN/BD/GLOBAL active; ID/MY/TR/GULF/PH/NP ready), region from `signup_country`, `my_region()`; `coin_packages.region` (+ INR/BDT/USD packages) and `internal_create_payment` refuses other regions' packages; `gift_catalog.regions`; `events`, `event_scores` (kept by triggers on `gifts` and ended `pk_battles`), `event_results`; `upsert_event`, `cancel_event`, `finalize_event`, `event_leaderboard`, `internal_finalize_due_events` |

| `…25040000_revoke_anon_review_host_application.sql` | Security advisor fix: signed-out callers can't execute `review_host_application()` |
| `…20261005010000_round3_fixes.sql` | gift `clawed_coins`/`idempotency_key` private (column grants), mutes unseat party guests, 20 s seat grace on reconnect, `ensure_profile` sets `country`, `request_translation` limits |
| `…20261005020000_pinned_profiles.sql` | `pinned_profiles` (verified IDs pinned on Home; public read, no client writes) + owner RPCs `set_profile_verified`, `set_profile_pinned` |
| `…20261005040000_round5_fixes.sql` | Realtime for `room_bans`/`streams`; ban clears blue tick + pin; `block_user`/`unblock_user` (blocks remove follows, block DMs and follows both ways); `my_withdrawable_coins()`; approved withdrawals can be rejected; disputes `closed` unfreeze wallets; PK invite/accept lock both rooms; seats freed on account deletion; host auto-approval only with `host_verification.auto_approve` |
| `…20261005030000_owner_verified.sql` | `profiles.owner_verified_at` (owner's blue tick, required for Home pins; cleared with its pin on account deletion), visible-only pin limit, empty display-name backfill, `muted_in_room` from `request_seat`/`approve_seat` |
| `20261004010000_avatars.sql` | Public `avatars` storage bucket; signed-in users write only `avatars/<their id>/` (Edit profile → Change photo) |
| `20261004020000_party_rooms.sql` | `rooms.mode` (`live`/`voice`/`video`), `room_seats` (voice 8 / video 6 guest seats), `seat_requests`; RPCs `set_room_mode`, `request_seat`, `approve_seat` (host or live room admin), `remove_from_seat`, `leave_seat`, `set_seat_muted`; seats/requests cleared when the room goes offline; no client write grants. Tests: `supabase/tests/97_party_rooms.sql` |
| `20261102020000_party_layout.sql` | `rooms.party_layout` (`spotlight`/`round`, default `spotlight`): the voice party seat layout everyone sees; changed only by the host through `set_party_layout`; no client write grant. Tests: `10_must_pass.sql` |
| `20261102030000_vip_membership.sql` | `vip_memberships` (tier vip/super/diamond, status, period end, Stripe ids; own row readable, no client writes), `vip_tier(user)` (tier only), `internal_set_vip` (service role, from Stripe subscription events), `platform_settings.vip_plans` (monthly prices, null = not on sale). Tests: `10_must_pass.sql` |
| `20261104010000_join_agency.sql` | `join_agency(p_code)` (a host without an agency joins an active one by code; audited), `my_agency()` (the caller's agency name). Tests: `10_must_pass.sql` |
| `20261104020000_agency_requests.sql` | `agency_requests` (one open request each; read own, admins read all; no client writes), `request_agency` (ID verified + 18+), `cancel_agency_request`, `agency_requests_admin`, `review_agency_request` (admin; approve calls `create_agency` and notifies), `set_agency_status` (admin), `agency_preview(code)` (rate-limited). Tests: `10_must_pass.sql` |
| `20261104030000_harden_search_path.sql` | Pins `search_path` on `_diamond_check_amount` (security advisor). |
| `20261105040000_separate_live_cover.sql` | Live cover separate from the profile: drops the profile → room cover sync triggers; `set_room_cover` only sets `rooms.cover_url` (new rooms still start with the profile cover). Tests: `10_must_pass.sql` |
| `20261105030000_admin_catalog.sql` | Admin console batch 2: `admin_coin_packages`, `admin_upsert_coin_package`, `admin_gifts`, `admin_upsert_gift`, `admin_frames`, `admin_upsert_frame`, `admin_audit_log`, `admin_set_word_filter`, `admin_remove_word_filter` (admins; audited before/after). Tests: `10_must_pass.sql` |
| `20261105020000_admin_console.sql` | Admin console batch 1: `admin_users`, `admin_user_detail`, `admin_lift_restriction`, `admin_hosts`, `admin_set_host_status`, `admin_live_rooms`, `admin_end_live`, `admin_payments` (platform admins; changes audited and notified). Tests: `10_must_pass.sql` |
| `20261105010000_graphql_automation.sql` | `pg_graphql` (camelCase), schema `automation` (views `pending_queue`, `daily_kpis`; role `automation_reader`), `private.automation_config` + `private.automation_event()` triggers on host applications, agency requests, withdrawals, refunds, reports, support tickets. Tests: `10_must_pass.sql` |
| `20261104050000_launch_pages.sql` | `export_my_data()` (own data, 3/day), `refund_requests_admin()`, `answer_support_ticket()` (admins). Tests: `10_must_pass.sql` |
| `20261104040000_account_deletion_v2.sql` | `internal_delete_account` also erases newer personal data (birth date, push tokens, agency-request contact details, photos, views, fan club, seats, DM prefs, notification settings, videos). Tests: `30_account_deletion.sql` |

| `…20261008010000_profile_frames.sql` | Coin shop for profile frames: `frame_catalog` (6 seeded frames, price + duration + drawing style), `user_frames` (ownership, expiry), `frame_purchases` (idempotent per user), `profiles.active_frame_id`; `buy_frame`, `equip_frame`; `coin_transactions.kind` gains `frame_purchase`; client writes revoked on all three tables |
| `…20261122020000_picture_frames.sql` | Five picture frames from the owner's artwork (`style.image`, drawn from `assets/frames/`), added off sale at a placeholder price of 1 until the owner prices them in Admin → Frames |
| `…20261122030000_picture_frames_2.sql` | Seven more picture frames from the owner's second sheet, off sale at a placeholder price of 1 |
| `…20261122040000_svip_levels.sql` | SVIP levels 1–10 from coins sent in gifts (net of clawbacks): `platform_settings.svip_levels` (owner's thresholds), `private.svip_level_for`, `private.coins_sent`, `svip_level(user)` (level only), `my_svip()`; `frame_catalog.min_svip` and `buy_frame` refuses with `svip_required` below it |
| `…20261122050000_svip_7_levels.sql` | SVIP becomes 7 levels at 20K, 40K, 60K, 80K, 100K, 120K and 140K coins sent; `min_svip` limited to 0–7 |
| `…20261122060000_vip_levels.sql` | VIP 1–7 from coins recharged: `platform_settings.vip_levels`, `private.coins_recharged` (purchase + reseller, minus refund/chargeback), `private.level_for`, `vip_level(user)` (level only), `my_vip_level()` (level, recharged, sent, next_at, levels) |
| `…20261122070000_vip_purchase.sql` | VIP is bought: `vip_purchases` (read own, no client writes), `platform_settings.vip_shop` (owner's prices per level + days; null = not on sale), `buy_vip(level, key)` (wallet lock, idempotent, ledger `vip_sales`, audit), `my_vip()`, `vip_level(user)` from unexpired purchases; `coin_transactions.kind` gains `vip_purchase`; SVIP = higher of recharged / sent levels (`private.svip_level_of`), used by `my_svip`, `svip_level`, `buy_frame`; `vip_levels` setting and `my_vip_level()` removed |
| `…20261122080000_vip_plans_wealth.sql` | `vip_shop` becomes `{plans: [1, 3, 12 months], prices: {"1"|"3"|"12": [7]}, min_wealth: [1,10,20,30,40,45,50]}`; `buy_vip(level, months, key)` refuses `wealth_level_required` below the Wealth step; `private.wealth_level_of`, `private.vip_max_buyable`; `my_vip()` adds `wealth_level`, `max_buyable` |
| `…20261122090000_vip_prices.sql` | Owner's VIP prices for 1 / 3 / 12 months, VIP 1–7 (`vip_shop.prices`) |
| `…20261209010000_phone_otp_sign_in.sql` | `internal_user_sign_in_check(user)` (service role only): may this account use a phone sign-in ticket? Refuses staff and restricted accounts like `internal_id_sign_in_lookup`; a user with no profile yet is allowed |
| `…20261010010000_gift_hot_rows.sql` | `private.gift_tallies` (clients have no access): gifts record the host share, stream totals, PK and event scores as tallies folded in with `SKIP LOCKED` (`private.fold_tally`), so gifts to one host don't queue; exact folds in `request_withdrawal`, `reverse_payment_coins`, `finalize_event` and BEFORE-UPDATE triggers when a stream or PK battle ends; `my_withdrawable_coins` counts unfolded tallies; new `settle_my_earnings()` |
| `…20261010020000_indexes.sql` | 21 indexes on foreign keys the app looks up by (seats, bans, viewers, blocks, agency membership used in RLS, host applications per agency, streams per room, chat per stream, partial indexes on rooms' current stream/battle, "my" lists, report/AI-action lookups). Not indexed on purpose: tiny catalogs, admin-only reviewer columns, `gifts.room_id` (never read, busiest write table) |
| `…20261010030000_rankings_cache.sql` | `private.rankings_cache`; `get_rankings` serves a shared copy (60 s, 15 s for live) and recomputes via `private.compute_rankings` (the old body) under an advisory lock |
| `…20261010040000_viewer_event_hot_rows.sql` | `internal_viewer_event`: viewer count written only when changed and skipped while another event holds the room row (SKIP LOCKED); stream peak written only when it rises |
| `…20261012010000_smart_search.sql` | `private.search_index_state` (room id, text hash, synced at): what the AI worker last sent to the Pinecone search index |
| `…20261013010000_payment_expired.sql` | `internal_fail_payment(provider_ref)` (service role): an expired or failed Stripe Checkout marks its still-pending payment `failed`; paid payments and coins are never touched |
| `…20261015010000_checkout_reuse.sql` | `internal_create_payment` takes a per-buyer advisory lock and reuses the buyer's pending Stripe payment for the same package (under 30 min old) instead of creating another, so retries can't produce two payments |
| `…20261017010000_payment_reconcile.sql` | `internal_expire_unstarted_payments(user)` (service role): closes a buyer's pending payments that never got a Stripe page, after 2 hours; used by `payments-reconcile` |
| `…20020000_gift_sections.sql` | `gift_catalog.section` (activity · fun · treasure · family · privilege · custom · svip): which gift panel tab lists the gift; Fun pre-filled from Animals/Party/Music/Neon/Magic |
| `20261018010000_downloads_bucket.sql` | Public `downloads` storage bucket (APK and its `latest.json`; written only by the service role via `apk-publish`, no client write policies) + `platform_settings.android_apk` (the EAS build the website offers) |
| `20261019010000_bug_fixes.sql` | `my_region()` signed-in only; indexes for 16 foreign keys; `internal_end_stream_by_livekit_room(room, created_at)` ignores a late room_finished for an earlier live; `streams.host_connected_at` + `private.end_unconnected_lives()` and a stale-seat sweep in `internal_viewer_event`; `set_avatar(path)` (own avatars folder only; clients lose `update (avatar_url)`, setting `media.avatars_base`); `send_direct_message` caps unanswered messages to strangers at 3 (`wait_for_reply`) |
| `20261019020000_analysis_fixes.sql` | `private.rate_limits` + `internal_rate_limit(key, limit, window_s)` (service role; the Edge Functions' rate limit when Upstash isn't configured); `host_applications.liveness_status` and `internal_submit_host_application(…, p_liveness_status)` (auto-approval needs Didit liveness Approved); `streams_sweep_unconnected` trigger (each new live ends dead ones); `internal_viewer_event` counts viewers from `viewers` instead of LiveKit's estimate; trigram indexes on `profiles.username` / `display_name` for people search |
| `20261019030000_security_fixes.sql` | `requesting_user_id()` ignores Supabase Auth tokens; `is_platform_admin()` needs an active, not deleted account; only a super admin can action a super admin; `create_media_upload` needs the host ID check; 5 support tickets a day; `host_applications.cnic_hash` + `internal_submit_host_application(…, p_cnic_hash)` (a CNIC reused by another account goes to review); reports/withdrawals no longer visible to agency staff; translations readable only for visible messages; `stream_coaching` (host-only AI coaching, moved from `streams.ai_summary`); Tor (`T1`) sign-ups don't take the device region |
| `20261026010000_ip_blocks.sql` | `private.blocked_ips` (addresses or ranges) and `public.check_request_ip()` run by the API before every request (`pgrst.db_pre_request`, HTTP 403); admin `block_ip()` / `unblock_ip()` (audited) |
| `20261027010000_privacy_settings.sql` | `profiles.hide_location`, `message_requests`, `pk_invites_followers_only` (enforced in `invite_pk_battle`); `profiles.who_can_message` (everyone / followers / nobody, enforced in `send_direct_message`: `messages_off`, `messages_followers_only`) and `profiles.hide_from_nearby`; `notification_settings` (own row, read-only to clients) + `set_notification_muted(group, muted)` for the optional groups `pk_battles` and `events`; `private.notify` skips muted groups |
| `20261028010000_onboarding_fan_club.sql` | `private.birthdates` (set once by `set_birth_date(date)`, audited) and `profiles.age_check` (unknown / adult / minor, not readable by others); `user_status()` returns `restricted` for minors; `internal_create_payment` refuses minors (`under_18`); `profiles.interests` (own update, known categories, max 6); `fan_club_members` (followers of a host join/leave themselves, public read); `dm_thread_prefs` (own pin / mute / cleared_at per conversation) |
| `20261028020000_live_guest.sql` | `party_capacity('live') = 1`: a solo live has one guest seat; `request_seat` / `approve_seat` accept solo lives (refuse `in_pk_battle`, and restricted accounts on approve); trigger `clear_live_guest_on_battle` empties the seat when a PK battle starts |
| `20261028030000_live_pause.sql` | `rooms.host_paused` + `set_live_paused(paused, reason)` (host's own live only, `no_face` / `host`, audited); `unpause_on_offline` clears it when the live ends |
| `20261031020000_social_profile.sql` | Social profile: `profile_photos` (gallery, up to 6, first = cover; readable by signed-in users, written only by `add_profile_photo` (own avatars/ folder, file must exist) / `remove_profile_photo` / `set_cover_photo`); `profile_views` (one visit per viewer per day, no client access; `record_profile_view`); `profile_card(user)` (fans, following, friends, lifetime beans, diamonds sent, diamonds bought for the VIP level, visitors, the host's active agency name); a deleted account's photos and visits are removed |
| `20261105080000_profile_visitors.sql` | Visitors list: `my_profile_visitors(p_limit)` returns the caller's own profile visitors (one row per person: last visit day, visit days), newest first; blocked people either way and deleted accounts left out; `profile_views` stays closed to clients |
| `20261105090000_visitors_page.sql` | `profile_views.last_at` (time of the latest visit that day, set by `record_profile_view`); `my_profile_visitors(p_limit)` now returns jsonb `{ total, today, visitors[] }` (last 30 by default, each with VIP progress `diamonds_bought`) |
| `20261105100000_self_send.sql` | Resellers (incl. owner) may send stock to their own wallet; agency owners (admin) from the agency balance; managers may not |
| `20261106010000_live_control.sql` | Live control: `rooms.pinned_message`, `goal_label`, `goal_target`, `goal_started_at`; host-only `set_room_pin`, `set_room_goal`, `host_live_stats`, `my_room_admins`, `set_room_admin_by_number`; signed-in `room_live_extras(room)` (pin + goal progress = gifts since the goal started) |
| `20261031010000_resellers.sql` | Official resellers for JazzCash / Easypaisa: `resellers` (user, WhatsApp, note, discount %, active; RLS on, no client grants); `list_resellers()` (signed-in users: active, good-standing resellers; owners: all); `set_reseller` / `remove_reseller` (owner, audited) |
| `20261030040000_auto_payouts.sql` | Automatic payouts: `withdrawals` gets status `sending` and `auto`, `payout_attempts`, `sending_since`, `payout_error`; setting `payouts` (`auto` off, `provider`, `max_auto_pkr` 25,000, `daily_auto_pkr` 100,000, `max_attempts` 3); `private.payout_config` (payouts-send URL + secret); before-insert trigger approves eligible withdrawals (`private.auto_payout_block`), after-insert/retry trigger wakes payouts-send (pg_net); `internal_claim_payouts` / `internal_payout_result` (service role); `retry_payout` (owner); `review_withdrawal` / `mark_withdrawal_paid` refuse payouts the provider was already asked about |
| `20261030030000_recharge_link.sql` | Web recharge link: `internal_recharge_lookup(user_number, agency_code)` (name, photo, the account's region packages; no account id) and `internal_create_recharge_payment(user_number, package, agency_code)` (pending Stripe payment with `agency_id`, retry within 30 min returns the same one). Service role only; banned / under-18 refused |
| `20261030020000_push_notifications.sql` | Push: `pg_net`; `push_tokens` (no client grants; `register_push_token` / `unregister_push_token`); `private.push_config` (push-send URL + secret, set once per project); triggers on `notifications`, `direct_messages` and `rooms.status → live` call `push-send` asynchronously (best effort, never blocks the action); `live_started` notifications for followers (30-min cooldown per host, skips muted `lives` and blockers); mute groups `lives` and `messages`; `internal_push_messages` / `internal_remove_push_tokens` (service role + secret) |
| `20261030010000_store_purchases.sql` | In-app purchases: `coin_packages.store_product_id` (`zynalive_diamonds_<coins>`, same id in Play Console and App Store Connect, shared by regions); `platform_settings.store_fees` (15% each); `internal_credit_store_purchase(user, provider, product, purchase_ref, order_ref)` (service role only: one credit per store purchase, refuses a purchase already credited to another account, minors and unknown products; ledger `store_fee` then the usual split, no agency margin). Refunds reuse `internal_refund_payment('gp:<order id>' / 'as:<transaction id>')` |
| `20261029010000_host_tools.sql` | Host tools: `rooms.sticker` (listed emojis) + `set_live_sticker`; `rooms.chat_mode` (everyone / followers / off) and `chat_slow_seconds` (0/5/10/30) + `set_chat_settings`, enforced in `send_chat_message` (`chat_off`, `chat_followers_only`, `chat_slow_mode`; host and room admins exempt); `live_newcomers()` (first-time viewers of the host, host only); `live_promotions` + `promote_live(minutes, key)` (paid, coin kind `promotion`, ledger `promotion_sales`, sets `rooms.promoted_until`); trigger clears sticker and promotion when a live ends |
| `20261119010000_seat_invites.sql` | Host or live room admin invites a viewer to join the live as a guest by voice or video: `seat_invites` (invitee reads only their own; no client writes), `room_seats.video` (false = mic-only guest); RPCs `invite_to_seat` (same checks as `approve_seat`, notifies the viewer) and `respond_seat_invite` (yes takes a free guest seat, invites last 2 minutes). Tests: `10_must_pass.sql` |
| `20261119020000_live_session_rules.sql` | Live-room rules (owner, 19 Nov): `room_moderate` mute/kick/block have no timer; mute and kick are cleared when the live ends (`clear_party_on_offline`, which also clears `seat_invites`), block stays until `unblock` (new `unkick` too). Chat is read per live (`messages.stream_id`). Tests: `10_must_pass.sql` |
| `20261119030000_xyz_diamonds.sql` | X · Y · Z game with real diamonds (owner, 19 Nov): `xyz_bet` debits the wallet (`coin_transactions.kind = 'game_bet'`), `xyz_settle` pays 2.9x to the wallet (`game_win`, once) and records `platform_ledger` `xyz_net`; `xyz_bets.currency` keeps old free-point bets unpaid; `xyz_state` returns `diamonds` (and `points` for old apps) and a 20-round history with your bet. Tests: `98_xyz_game.sql` |
| `20261119040000_gift_catalog_70.sql` | The 70-gift list: `gift_catalog.category` and `image` (g01–g70); 6 old gifts updated in place, Chai and Star switched off. |
| `20261119050000_end_live_when_host_leaves.sql` | `internal_viewer_event`: the host's own LiveKit leave ends the live at once (`private.end_stream`, audited `live_ended_host_left`), unless the host joined in the last 5 s (reconnect); `streams.host_last_joined_at`. Tests: `10_must_pass.sql` |
| `20261119060000_live_pause_time.sql` | Paused time isn't live time: `rooms.host_paused_at`, `streams.paused_seconds` (added on resume and when a live ends paused); `private.end_stream` adds only unpaused time to `hosts.total_live_seconds`. Tests: `10_must_pass.sql` |
| `20261224020000_admin_revenue_report.sql` | Owner Reports & Analytics screen (owner, 24 Dec 2026): `admin_revenue_report(p_days)`, read-only, `is_platform_admin()`-gated, no new tables — revenue KPIs/30-day chart/by-source breakdown over `payments` (scoped to PKR; other currencies' totals aren't summed in), top gifts by coins from `gifts`. Powers `AnalyticsSection` in `AdminConsole.tsx`. |

*(This table isn't kept in lock-step with every migration — the repo has moved well past the entries above; see `docs/REMAINING_WORK.md` for the freshest overall status.)*

(Files `20260925…` sort after `20260924…`; the short names above drop the date prefix.)

Architecture table names map 1:1 except: `users` → Clerk + `profiles`;
`rankings` is computed by `get_rankings()` instead of stored.

## X · Y · Z game (`20261105050000_xyz_game.sql`)

- `xyz_rounds` (round_no = floor(epoch/40), times, 9 cards, hand names, winner, Zyna AI's seat and stake, settled), `xyz_bets` (one seat per user per round, amount ≤ 100,000, payout once settled), `xyz_players` (game points, daily top-up date, played, won). RLS on, no client grants: everything goes through `xyz_state()` / `xyz_bet()`.
- Rounds older than a day are deleted when rounds settle. A deleted account's bets and points are removed by the `xyz_forget_deleted` trigger on `profiles.deleted_at`.

## Conventions

- Identity: `public.requesting_user_id()` = Clerk `sub`.
- Clients read via RLS and write only where a policy allows (follows, blocks,
  own profile fields, read receipts). Everything else goes through
  `security definer` RPCs with `set search_path = ''`.
- `internal_*` functions: service role only. `private.*` helpers: not exposed.
- Errors: RPCs `raise exception '<code>'` (e.g. `insufficient_coins`); the app
  maps codes to copy in `src/lib/errors.ts`.
- Every privileged action writes `audit_logs` (`actor_kind` user/ai/system).

## Database concepts, in this schema

Ten standard database concepts, each with where Zynalive actually does it (or doesn't yet).

- **Indexing** — `…20261010020000_indexes.sql` (21 indexes on foreign keys the app looks up by: seats, bans, viewers, blocks, agency membership used in RLS, host applications per agency, streams per room); trigram indexes on `profiles.username`/`display_name` for people search (`…20261019020000_analysis_fixes.sql`). Deliberately *not* indexed: tiny catalogs, admin-only reviewer columns, `gifts.room_id` (never read, the busiest write table).
- **Normalization** — a host's name lives once, in `profiles.display_name`; `gifts` and `coin_transactions` reference `sender_id`/`host_id` (foreign keys), never a copy of the name.
- **Denormalization** — `creator_earnings`/`private.gift_tallies` keep a running total instead of summing every row in `gifts` on each read (`…20261010010000_gift_hot_rows.sql`); `private.rankings_cache` serves a shared, periodically recomputed copy of `get_rankings()` instead of computing it per request (`…20261010030000_rankings_cache.sql`).
- **Transaction** — `send_gift()` and the other money RPCs debit the sender's wallet and credit the host's earnings inside one `plpgsql` function; Postgres commits or rolls back the whole thing, so a gift is never half-applied.
- **ACID** — the whole coin/gift ledger: `coin_transactions`, `gift_catalog`, `creator_earnings`, idempotency keys on purchases and gifts, `processed_webhook_events` so a replayed Stripe/webhook event is never applied twice.
- **Deadlock (avoidance)** — per-buyer advisory locks in `internal_create_payment` (checkout reuse) and a global advisory lock when issuing a new unique ID (`…170000_unique_ids.sql`) serialize the risky paths before they can contend; `private.fold_tally` uses `SKIP LOCKED` so gifts to one busy host never queue behind each other.
- **Read replica** — not used. Zynalive runs a single Supabase Postgres instance; `rankings_cache` and `gift_tallies` cut read load by precomputing instead of fanning reads out to a replica.
- **Connection pooling** — handled by Supabase's pooler (Supavisor/PgBouncer): every Edge Function's `adminClient()` and the app's PostgREST calls share a small pool of real Postgres connections rather than opening one per request.
- **Sharding** — not used. `regions` (`…25030000_regions_events.sql`) splits data by *business logic* (PK/IN/BD/GLOBAL coin packages and payment rules), not by database shard — everything still lives in one project.
- **Query optimization** — Home's Featured row fetches only the top `FEATURED_SLOTS` (27) live rooms, ordered by viewer count, not every live room (`src/components/PinnedProfiles.tsx`); `admin_live_rooms` and similar admin RPCs page and filter server-side rather than shipping the whole table to the client.

## Reseller stock (`20261031030000_reseller_stock.sql`)

- `resellers.stock` (bigint, ≥ 0): diamonds a reseller holds to sell on.
- `reseller_stock_entries`: every movement (`stock_added`, `stock_removed`, `sent`), with `stock_after`, the recipient, rupees received and an idempotency key unique per reseller. RLS on, no client grants; read through `my_reseller_stock()`.
- `coin_transactions.kind` adds `reseller`.

## Official accounts (`20261101040000_official_accounts.sql`)

- `profiles.is_official` (public read, not client-writable): Zynalive's own brand accounts, shown with an Official badge.
- `create_official_account(name, bio, avatar_url)` owner only: inserts a profile with id `official_<uuid>` (no Clerk user, so no sign-in), a real 8-digit ID and a generated username; audited.

## Pinned covers (`20261101030000_pinned_covers.sql`)

- Up to 25 pinned IDs on Home (`set_profile_pinned`): any active account (not deleted, banned or restricted); the owner's tick is no longer required and `set_profile_verified(false)` keeps the pin.
- `pinned_profiles.cover`: name of one of the app's own covers (`^[a-z0-9-]{1,40}$`, public read); `set_pinned_cover(user, cover | null)` owner only.

## Agency commission and owner share (`20261101010000_agency_commission.sql`, `20261101020000_commission_beans.sql`)

- `withdrawals.agency_id`, `agency_amount_minor`, `owner_amount_minor`, `commission_coins`: set by `request_withdrawal` (shares only on gift beans).
- `creator_earnings.commission_balance`: the part of the balance that came from shares (spent first, no further shares; cashing out still needs Didit verification).
- Trigger `withdrawals_credit_shares` (status → `paid`): `private.credit_commission()` adds the agency share to the agency owner and the owner share to `withdrawal.owner_user_id`, as beans at `pkr_per_coin` (earning entry kinds `agency_commission`, `owner_share`).
- `creator_earnings`, `earning_entries`, `withdrawals` reference `profiles` (not `hosts`).
- `agency_commission(agency)`: earned and pending, for the agency's admins/managers and the owner.
- `agencies.country` + `admin_set_agency_country(agency, country)` (platform admins) + `agency_owner_country(user)` (`20261121030000_agency_country.sql`): the agency owner's country tag.
- `agency_stats(agency, days)` (`20261121020000_agency_stats.sql`): read-only numbers for the agency center's Data tab: daily host gift beans, paid commission, cash-outs, new and earning hosts, and live time. Same access as `agency_commission`.

## Agency diamond balance (`20261031040000_agency_balance.sql`)

- `agencies.diamond_balance` (bigint, ≥ 0).
- `agency_balance_entries`: `topup`, `taken_back`, `sent`, with `balance_after`, recipient, rupees received and an idempotency key unique per agency. RLS on, no client grants; read through `agency_balance()`.
- `private.agency_role(agency, user)`: `admin` for the manager of record, else the member role.
- `coin_transactions.kind` adds `agency`.

### Levels (`20261113010000_levels.sql`)

- `platform_settings.levels`: `{wealth:{base,exp,max}, host:{base,exp,max}}`. Level L starts at round(base × (L−1)^exp).
- `private.level_on_curve(amount, curve)` → `{level, amount, current, next, max}` (`next` null at the top).
- `public.my_levels()` (authenticated only): wealth from diamonds you spent on gifts (minus claw-backs), host from diamonds you received in gifts (since `20261113020000`); result includes `targets` (every level's start). Index `gifts_sender_idx`.
- `platform_settings.level_privileges` (`20261113030000`): `{wealth:[...], host:[...]}`, items `{from, title, body, badge: vip|level, href?, soon?}`; shown on the level pages; owner edits with `set_platform_setting`.
- `platform_settings.app_release` (`20261113080000`): `{latest_build, version, url}`. Phones whose build number (`EXPO_PUBLIC_APP_BUILD`, set by the APK workflow) is lower show an "A new version is ready · Update" bar; old versions keep working (owner, 13 Nov). Raise `latest_build` after each new APK (`set_platform_setting`).
- `public.levels_of(text[])` (`20261113040000`): `{user_id: {wealth, host}}` levels for up to 100 people (live-room badges); authenticated only; no amounts.
- `referrals` (`20261113050000`): `user_id` (pk) → `referrer_id`; RLS select own rows only, no client writes. `claim_referral(code)` (once, ≤ 7 days after sign-up, not own code), `my_referrals()` (count + people, went_live). No rewards.
- `rooms.notice` (`20261113060000`): host's room notice (≤ 80 chars, filtered), set only via `set_room_notice(text)`.
- `messages.kind` (`20261113070000`): `chat` | `system`. System lines come only from triggers: `viewers` (joined, at most once per 5 min) and `room_bans` (muted / kicked by).
- `pk_settings` (`20261114010000`): per-host PK Setting — `duration_seconds` 180/300/600 (used by `respond_pk_battle` for battles the host starts), `random_region` any/country, `recommend`. Select for authenticated; writes only via `set_pk_settings(int, text, boolean)` (hosts only).
- `20261122010000_video_party_5_seats.sql`: video (multi-guest) parties hold 5 guests (`private.party_capacity`); voice stays 8, solo live 1.

## Staff authenticator codes (`20261210010000_staff_totp.sql`)

- `staff_totp`: one row per account with two-step on (or being set up): the authenticator key, `confirmed_at`, `last_step` (no replays), backup-code hashes and the wrong-code counter. RLS on, no grants.
- `staff_step_ups`: Clerk sessions (`sid`) that passed the code, valid 12 hours. RLS on, no grants.
- RPCs for signed-in users: `staff_totp_status()`, `staff_totp_begin()`, `staff_totp_confirm(code)`, `staff_totp_verify(code)`, `staff_totp_new_backup_codes(code)`, `staff_totp_disable(code)`. Internal only: `totp_code`, `base32_encode`, `staff_totp_check`, `staff_step_up_record`, `staff_totp_make_backup_codes`.
- `staff_second_factor_ok()` and `set_staff_two_step()` now also accept a session verified here.

## Health checks (`20261210020000_health_checks.sql`)

- `health_runs`: one row per 5-minute check (ok, each check's result and time, fixes made). RLS: only platform admins can read; nobody can write except the service role.
- `internal_health_key_ok(key)`: compares the caller's key with the Vault secret `health_check_key` (service role only).
- `internal_health_snapshot()`: stuck payments, live rooms, messages in the last hour, new users and paid recharges this week, database size (service role only).
- pg_cron jobs `health-check-5min` (every 5 min) and `health-check-weekly` (Mondays 04:07 UTC) call the function through pg_net, reading `project_url` and `health_check_key` from Vault at run time.

## Console Home numbers (`20261224010000_admin_dashboard.sql`)

`admin_dashboard()` (platform admins, read-only): today's paid revenue per currency, gifts and new users today, 13 weeks of gift coins, pending payouts per currency, top 4 hosts of 7 days, 4 latest open reports. Days and weeks are UTC. Tests: `10_must_pass.sql`.

## `my_staff_role()` (`20261231000000_staff_own_role_rpc.sql`)

`profiles` has no table-level `GRANT` for `authenticated` — every read goes through a security
definer RPC, same as `requesting_user_id()`. `my_staff_role()` returns the caller's own
`profiles.role` (`select role from profiles where id = requesting_user_id()`), for `StaffSignIn.tsx`'s
portal-role check — which used to read `profiles` directly and 403, signing staff accounts out
within a second of a correct sign-in (owner's bug report, 31 Dec 2026). `revoke all ... from public, anon`;
`grant execute ... to authenticated`. Tests: `10_must_pass.sql`.
