-- Phase 1 schema. Tokens (email confirmation, password reset, sessions) are stored hashed,
-- so a leaked database cannot be used to confirm or hijack accounts.

CREATE TABLE users (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  username          TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(username) BETWEEN 3 AND 30),
  email             TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(email) <= 254),
  password_hash     TEXT NOT NULL,
  verified          INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
  verify_token_hash TEXT,
  reset_token_hash  TEXT,
  reset_expires     TEXT,
  notify_comments   INTEGER NOT NULL DEFAULT 1 CHECK (notify_comments IN (0, 1)),
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_users_verify_token ON users (verify_token_hash);
CREATE INDEX idx_users_reset_token ON users (reset_token_hash);

CREATE TABLE images (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  filename   TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_images_gallery ON images (created_at DESC, id DESC);
CREATE INDEX idx_images_user ON images (user_id);

CREATE TABLE comments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  image_id   INTEGER NOT NULL REFERENCES images (id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  body       TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 500),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_comments_image ON comments (image_id, created_at);

CREATE TABLE likes (
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  image_id   INTEGER NOT NULL REFERENCES images (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, image_id)
);
CREATE INDEX idx_likes_image ON likes (image_id);

-- Server-side sessions. id_hash is HMAC(session cookie value); the cookie itself is never stored.
CREATE TABLE sessions (
  id_hash    TEXT PRIMARY KEY,
  user_id    INTEGER REFERENCES users (id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions (user_id);
CREATE INDEX idx_sessions_expiry ON sessions (expires_at);
