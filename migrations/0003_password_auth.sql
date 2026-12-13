CREATE TABLE owner_auth (
  id INTEGER PRIMARY KEY CHECK(id=1),
  password_hash TEXT NOT NULL,
  password_enabled INTEGER NOT NULL DEFAULT 1,
  updated INTEGER NOT NULL DEFAULT (unixepoch())
);
ALTER TABLE kitchen ADD COLUMN media_epoch INTEGER NOT NULL DEFAULT 0;
ALTER TABLE kitchen ADD COLUMN media_secret TEXT NOT NULL DEFAULT '';
