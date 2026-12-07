-- People who have signed in. Nobody gets past the door until status is 'approved'.
CREATE TABLE users (
  email      TEXT PRIMARY KEY,           -- lowercased Google account address
  name       TEXT NOT NULL,              -- given name, shown on ticks ("Sam", "Patrick")
  status     TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'denied')),
  is_admin   INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_seen  TEXT,
  decided_by TEXT,
  decided_at TEXT
);

-- One row per checklist page. The page's HTML lives in KV under board:<slug>.
CREATE TABLE boards (
  slug       TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  book       TEXT NOT NULL DEFAULT '',   -- groups boards on the home page
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT ''
);

-- Shared ticks and notes. value is whatever string the page stored (the
-- posting tracker stores {"v":..,"who":..,"at":..} JSON); who/at are the
-- server's own record of the last write.
CREATE TABLE board_state (
  board TEXT NOT NULL,
  key   TEXT NOT NULL,
  value TEXT NOT NULL,
  who   TEXT NOT NULL,
  at    TEXT NOT NULL,
  PRIMARY KEY (board, key)
);
