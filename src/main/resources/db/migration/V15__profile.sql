-- Profile identity appended after the account columns. SQLite ALTER TABLE
-- appends, so the order matches a database migrated from V14.
ALTER TABLE "user" ADD COLUMN username TEXT;
ALTER TABLE "user" ADD COLUMN photo TEXT;
ALTER TABLE "user" ADD COLUMN banner TEXT;

-- Claimed profiles get a stable handle; the seeded unclaimed row stays NULL
-- until signup derives one.
UPDATE "user" SET username = 'user' || id WHERE email IS NOT NULL AND username IS NULL;
