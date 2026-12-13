CREATE TABLE IF NOT EXISTS boats (
  id TEXT PRIMARY KEY CHECK(length(id) = 36),
  owner TEXT NOT NULL,
  nonce TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  body TEXT NOT NULL CHECK(length(body) <= 420),
  paper TEXT NOT NULL CHECK(paper IN ('ivory','notebook','kraft','blue','floral')),
  status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  spread INTEGER NOT NULL,
  UNIQUE(owner, nonce),
  UNIQUE(owner, fingerprint)
);
CREATE INDEX IF NOT EXISTS boats_circulation ON boats(status, spread);
CREATE INDEX IF NOT EXISTS boats_expiry ON boats(expires);

CREATE TABLE IF NOT EXISTS reports (
  boat TEXT NOT NULL REFERENCES boats(id) ON DELETE CASCADE,
  by_owner TEXT NOT NULL,
  reason TEXT NOT NULL CHECK(reason IN ('harm','privacy','spam','other')),
  created INTEGER NOT NULL,
  PRIMARY KEY(boat, by_owner)
);
CREATE INDEX IF NOT EXISTS reports_created ON reports(created);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  boat TEXT NOT NULL REFERENCES boats(id) ON DELETE CASCADE,
  owner TEXT NOT NULL,
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 120),
  status TEXT NOT NULL CHECK(status IN ('pending','approved')),
  created INTEGER NOT NULL,
  UNIQUE(boat, owner)
);

CREATE TABLE IF NOT EXISTS rate (
  bucket TEXT NOT NULL,
  window INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (bucket, window)
);
CREATE INDEX IF NOT EXISTS rate_window ON rate(window);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
