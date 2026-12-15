-- Only approved profile snapshots are used for public routing and bylines.
CREATE TABLE IF NOT EXISTS profiles (
  user_id INTEGER PRIMARY KEY,
  handle TEXT NOT NULL UNIQUE,
  data TEXT NOT NULL,
  sha TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  handle TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('profile','post')),
  data TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','pending','changes','publishing','approved','declined')),
  version INTEGER NOT NULL DEFAULT 1,
  feedback TEXT NOT NULL DEFAULT '',
  updated INTEGER NOT NULL,
  publication_day TEXT
);
CREATE INDEX IF NOT EXISTS my_work ON submissions(user_id, updated DESC);
CREATE INDEX IF NOT EXISTS review_queue ON submissions(status, updated);
CREATE UNIQUE INDEX IF NOT EXISTS active_profile ON submissions(user_id)
  WHERE kind='profile' AND status NOT IN ('approved','declined');
