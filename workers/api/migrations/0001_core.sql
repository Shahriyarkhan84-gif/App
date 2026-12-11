-- Phase 1 of the Cloudflare move (owner, 11 Dec 2026: Clerk users, Workers backend, D1 database,
-- R2 files). Users, social graph, notifications and public catalog data. Money tables (wallets,
-- payments, gifts sent, withdrawals) come in a later phase, after their rules are rebuilt and tested.
-- D1 has no row level security: every read and write is checked in the Worker (src/), never by the app.

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,                       -- Clerk user id
  user_number INTEGER NOT NULL UNIQUE,       -- public 8-digit Zynalive ID
  username TEXT UNIQUE,
  display_name TEXT,
  avatar_url TEXT,
  bio TEXT CHECK (bio IS NULL OR length(bio) <= 300),
  country TEXT,
  language TEXT NOT NULL DEFAULT 'en',
  email TEXT,
  role TEXT NOT NULL DEFAULT 'USER',         -- changed only by staff endpoints, never by the user
  status TEXT NOT NULL DEFAULT 'active',     -- active | restricted | banned (staff only)
  status_until TEXT,
  verified_at TEXT,
  deleted_at TEXT,
  signup_country TEXT,
  active_frame_id TEXT,
  who_can_message TEXT NOT NULL DEFAULT 'everyone',
  hide_from_nearby INTEGER NOT NULL DEFAULT 0,
  hide_location INTEGER NOT NULL DEFAULT 0,
  message_requests INTEGER NOT NULL DEFAULT 1,
  pk_invites_followers_only INTEGER NOT NULL DEFAULT 0,
  interests TEXT NOT NULL DEFAULT '[]',      -- JSON array
  is_official INTEGER NOT NULL DEFAULT 0,
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS follows (
  follower_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  followee_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (follower_id, followee_id),
  CHECK (follower_id <> followee_id)
);
CREATE INDEX IF NOT EXISTS follows_followee ON follows (followee_id);

CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

CREATE TABLE IF NOT EXISTS profile_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL,                      -- object key in the R2 bucket zynalive-media
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS profile_photos_user ON profile_photos (user_id, position);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  data TEXT NOT NULL DEFAULT '{}',           -- JSON
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notification_settings (
  user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  muted TEXT NOT NULL DEFAULT '[]',          -- JSON array of muted types
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Public catalog (read by anyone; written only by staff or the sync from Supabase during the move).
CREATE TABLE IF NOT EXISTS gift_catalog (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, icon TEXT, image TEXT, coin_price INTEGER NOT NULL CHECK (coin_price > 0),
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER, regions TEXT, category TEXT, section TEXT
);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT, kind TEXT NOT NULL, region TEXT,
  starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', created_at TEXT
);
CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY, host_id TEXT NOT NULL REFERENCES profiles(id), title TEXT, category TEXT, cover_url TEXT,
  status TEXT NOT NULL DEFAULT 'offline', viewer_count INTEGER NOT NULL DEFAULT 0, mode TEXT, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS rooms_live ON rooms (status, viewer_count DESC);

CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES ('0001_core', strftime('%Y-%m-%dT%H:%M:%fZ','now'));
