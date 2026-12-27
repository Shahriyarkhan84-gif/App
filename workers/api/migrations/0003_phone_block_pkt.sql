-- Pakistan login flow (owner diagram, 27 Dec 2026): 5 codes-or-wrong-tries then blocked until the
-- next 12:00 Pakistan time (fixed daily reset, not a rolling window). Replaces the rolling "send"
-- rate limit in phoneAuth.ts's own `rateLimit()` for this one rule; the separate 10-per-15-minutes
-- "verify" limit there is unrelated (API abuse, not the login-attempts counter) and is unchanged.
CREATE TABLE IF NOT EXISTS phone_login_block (
  phone TEXT PRIMARY KEY,
  tries INTEGER NOT NULL DEFAULT 0,
  blocked_until TEXT
);
