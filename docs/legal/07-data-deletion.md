# 07 · Data deletion

**Status: ✅ Built; v2 fix waiting for the owner to approve in Supabase.**

- In the app: Me → Settings → **Delete account** (confirmation, then the `delete-account` Edge Function: verifies the user, rate-limited, anonymises data, then deletes the Clerk login). Also `/account-deletion` (public page for the Play Store) and Clerk's `user.deleted` webhook.
- Blocked only while a withdrawal is pending (money owed is settled first).

**Found in this review:** deletion missed personal data in tables added after September (birth date, push tokens, agency-request WhatsApp/city, extra photos, profile views, fan club, party seats, DM preferences, notification settings, uploaded videos, reseller listing). Fixed in `supabase/migrations/20261104040000_account_deletion_v2.sql`, tested in `supabase/tests/30_account_deletion.sql` (all database tests pass). **Applying it to the live database is waiting for the owner's approval in Supabase.**

Kept after deletion (see 08): payments, ledgers, gifts, earnings, withdrawals, reports and audit logs, linked to "Deleted user".

Gaps to close: storage files (avatars, extra photos, covers, videos) are hidden but the files themselves should be removed by a storage clean-up job; requests by email are handled by an admin running the same function.

Rule for developers: any new table with personal data must be added to `internal_delete_account()` and to `30_account_deletion.sql` (TESTING.md).
