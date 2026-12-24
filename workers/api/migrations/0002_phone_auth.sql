-- Phone sign-in on Cloudflare (owner, 24 Dec 2026: Twilio Verify, replacing the 22 Dec Vonage
-- decision for this flow — Vonage via supabase/functions/phone-otp stays live for the current app
-- until it's switched over to this Worker endpoint). No request-id token needed: unlike Vonage,
-- Twilio Verify's check is keyed by phone number itself, so there's nothing to sign/verify between
-- the send and verify calls.

ALTER TABLE profiles ADD COLUMN phone_number TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS profiles_phone_idx ON profiles (phone_number) WHERE phone_number IS NOT NULL;

-- Rate limiting for /v1/auth/phone/*: D1 has no TTL, so old rows are pruned by the same call that
-- reads them (DELETE WHERE created_at < window-start) rather than a separate cron job.
CREATE TABLE IF NOT EXISTS phone_otp_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('send', 'verify')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS phone_otp_attempts_phone_idx ON phone_otp_attempts (phone, kind, created_at);
