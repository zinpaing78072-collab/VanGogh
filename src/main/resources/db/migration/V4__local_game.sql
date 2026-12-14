-- My Games: local game installs, referenced where they live.
--
-- A row can exist before it is linked: a game added from the Games form keeps
-- its catalogue title and artwork while folder and executable stay NULL, so the
-- page can show it in "Needs setup" until the install folder is chosen.
--
-- folder is the absolute install folder and executable is the absolute game
-- file inside it. Neither is copied into the app directory. game_key is
-- thegamesdb:<id> for a catalogue game or folder:<path> for a folder import,
-- which makes both add routes idempotent for one user.
--
-- The partial unique index stops two rows claiming the same install folder
-- while leaving every unlinked row (folder NULL) alone.

CREATE TABLE local_game (
  local_game_id  INTEGER PRIMARY KEY,
  user_id        INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  game_key       TEXT    NOT NULL,
  title          TEXT    NOT NULL,
  year           INTEGER NOT NULL DEFAULT 0,
  genre          TEXT    NOT NULL DEFAULT '',
  cover_url      TEXT    NOT NULL DEFAULT '',
  folder         TEXT,
  executable     TEXT,
  added_at       INTEGER NOT NULL,
  last_played_at INTEGER,
  UNIQUE (user_id, game_key)
);

CREATE UNIQUE INDEX local_game_folder ON local_game (user_id, folder)
  WHERE folder IS NOT NULL;
CREATE INDEX local_game_added ON local_game (user_id, added_at DESC);
