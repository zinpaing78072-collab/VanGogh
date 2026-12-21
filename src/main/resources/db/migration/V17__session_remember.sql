-- Whether the sign-in asked the app to remember the session across launches.
-- Existing rows keep the old behaviour; a sign-in with Remember me unchecked
-- writes 0 and the next launch clears the row and asks for the password again.
ALTER TABLE session ADD COLUMN remember INTEGER NOT NULL DEFAULT 1;
