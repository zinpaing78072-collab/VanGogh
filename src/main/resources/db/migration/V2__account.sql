-- Column order matters: ALTER TABLE ADD COLUMN appends, and a fresh database
-- built from V1+V2 must match a legacy database migrated from v1 exactly.
-- Do not reorder these two lines, and do not add columns to "user" in V1.
ALTER TABLE "user" ADD COLUMN email TEXT;
ALTER TABLE "user" ADD COLUMN password_hash TEXT;

-- NULL is the seeded, unclaimed row; the partial index documents that and
-- keeps the uniqueness honest.
CREATE UNIQUE INDEX user_email ON "user"(email) WHERE email IS NOT NULL;

CREATE TABLE password_reset (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  code_hash   TEXT    NOT NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  consumed_at INTEGER
);

CREATE INDEX password_reset_user ON password_reset (user_id, created_at DESC);

-- "Logged in". Exactly one row while a session exists; Logout and a password
-- change both DELETE it, so an old resume cannot outlive the credential.
CREATE TABLE session (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  user_id    INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
