-- One rollback point. Keep each row separate to respect D1 value size limits.
CREATE TABLE restore_point (
  seq INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,
  data TEXT NOT NULL CHECK(json_valid(data)),
  created INTEGER NOT NULL DEFAULT (unixepoch())
);
