-- My Games: extra launch files the user adds by hand.
--
-- A folder import detects every launchable file inside the install folder, so
-- the page can offer a picker. Some games start through a shortcut that lives
-- outside that folder (a Desktop or Start Menu .lnk), and that path has to
-- survive a restart. This table holds those explicitly added files, referenced
-- in place and never copied; the selected one is still recorded on
-- local_game.executable.
--
-- The composite foreign key ties a launch file to its row, so removing a game
-- drops its extra launch files with it. UNIQUE(user_id, game_key, path) makes
-- dropping the same shortcut twice idempotent.

CREATE TABLE local_game_launch (
  local_game_launch_id INTEGER PRIMARY KEY,
  user_id              INTEGER NOT NULL,
  game_key             TEXT    NOT NULL,
  path                 TEXT    NOT NULL,
  added_at             INTEGER NOT NULL,
  UNIQUE (user_id, game_key, path),
  FOREIGN KEY (user_id, game_key)
    REFERENCES local_game (user_id, game_key) ON DELETE CASCADE
);

CREATE INDEX local_game_launch_game ON local_game_launch (user_id, game_key);
