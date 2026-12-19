-- Earlier registrations have an unknown RP until their next verified login.
ALTER TABLE passkeys ADD COLUMN rp_id TEXT NOT NULL DEFAULT '';
ALTER TABLE passkeys ADD COLUMN name TEXT NOT NULL DEFAULT '';
ALTER TABLE passkeys ADD COLUMN last_used INTEGER;
-- Existing live Workers insert two positional values into sessions. Keep
-- that shape valid during rolling upgrades and after a Worker rollback.
CREATE TABLE session_devices (
  digest TEXT PRIMARY KEY REFERENCES sessions(digest) ON DELETE CASCADE,
  device TEXT NOT NULL,
  credential TEXT
);
CREATE INDEX login_limit_expiry ON login_limits(expires);
CREATE TABLE recovery_codes (
  digest TEXT PRIMARY KEY,
  created INTEGER NOT NULL DEFAULT (unixepoch())
);
