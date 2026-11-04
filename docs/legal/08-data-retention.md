# 08 · Data retention

**Status: ⚠️ Policy set; two clean-up jobs still to build.**

| Data | Kept for | How it ends |
|---|---|---|
| Account, profile, follows, DMs, notifications | While the account is open | Deleted on account deletion (07) |
| Room chat | While the account is open | Blanked on deletion |
| Live video | Not stored | — |
| Replays and uploads | Until removed by host/moderator, or deletion | Status `removed` on deletion; **file clean-up job to build** |
| Host verification (no photos) | While hosting | Deleted on account deletion |
| Payments, ledgers, gifts, earnings, withdrawals | **6 years** | Anonymised on deletion; **6-year purge job to build** |
| Audit logs (admin actions) | 6 years | Purge job to build |
| Rate-limit counters | 2 days | Automatic (`internal_rate_limit`) |
| Support tickets | While the account is open | Blanked on deletion |
| Analytics (PostHog) | 12 months | Set in PostHog (owner) |
| Crash reports (Sentry) | 90 days | Set in Sentry (owner) |
| Backups | 7 days (Supabase Pro) | Rolling; **needs Pro plan** |

Six years matches common tax record rules; confirm the period with your accountant or lawyer.
