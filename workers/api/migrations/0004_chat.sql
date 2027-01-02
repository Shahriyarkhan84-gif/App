-- Phase 2 of the Cloudflare move (docs/CLOUDFLARE_MIGRATION.md): chat (DMs, live-room chat).
-- Persisted here so history can be read over REST; live delivery is over WebSocket via the
-- ChatRoomDO/DmThreadDO Durable Objects in src/chat.ts, which also write these rows on send.
-- Room moderation (mute/kick/room-admin) is out of scope for this phase -- it depends on the
-- room/host data model Phase 3 builds; every signed-in, non-blocked user may post for now.

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 300),
  status TEXT NOT NULL DEFAULT 'visible',   -- visible | hidden (moderation; no AI pipeline here yet)
  kind TEXT NOT NULL DEFAULT 'chat',        -- chat | system
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS messages_room ON messages (room_id, created_at);

CREATE TABLE IF NOT EXISTS direct_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 300),
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (sender_id <> recipient_id)
);
CREATE INDEX IF NOT EXISTS dm_pair ON direct_messages (sender_id, recipient_id, created_at);
CREATE INDEX IF NOT EXISTS dm_pair_rev ON direct_messages (recipient_id, sender_id, created_at);

CREATE TABLE IF NOT EXISTS dm_thread_prefs (
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  other_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  cleared_at TEXT,
  PRIMARY KEY (user_id, other_id)
);

INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES ('0004_chat', strftime('%Y-%m-%dT%H:%M:%fZ','now'));
