DELETE FROM sessions;
CREATE TABLE passkeys (
  id TEXT PRIMARY KEY,
  public_key BLOB NOT NULL,
  counter INTEGER NOT NULL,
  created INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE bootstrap (
  id INTEGER PRIMARY KEY CHECK (id=1),
  digest TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE TABLE ceremonies (
  digest TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('first','add','login')),
  binding TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX ceremony_expiry ON ceremonies(expires);
CREATE TRIGGER consume_bootstrap AFTER INSERT ON passkeys BEGIN
  DELETE FROM bootstrap;
  DELETE FROM ceremonies WHERE purpose='first';
END;
