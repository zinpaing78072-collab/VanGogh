-- My Movies: local video files, referenced where they live.
--
-- A row is one film on disk. folder is the absolute folder a folder import
-- reads from and file is the absolute video inside it: the one the player
-- opens. A folder may hold several videos (a film plus its extras) and the
-- detail's dropdown switches file. A single-file import records only that file.
-- Neither path is copied into the app directory. movie_key is file:<path> for a
-- single picked video or folder:<path> for a folder import, which makes every
-- add route idempotent for one user.
--
-- The partial unique index stops two rows claiming the same video while leaving
-- folder rows without a chosen file alone. A folder can be referenced by more
-- than one row, so it is not unique.
--
-- Watch state is a cache of the position the player last showed: progress is
-- position / duration in 0..1, and last_watched_at is epoch seconds (0 =
-- never). The position and duration are whole seconds, which is all the
-- resume seek needs.

CREATE TABLE local_movie (
  local_movie_id   INTEGER PRIMARY KEY,
  user_id          INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  movie_key        TEXT    NOT NULL,
  title            TEXT    NOT NULL,
  folder           TEXT,
  file             TEXT,
  added_at         INTEGER NOT NULL,
  last_watched_at  INTEGER NOT NULL DEFAULT 0,
  position_seconds INTEGER NOT NULL DEFAULT 0,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  progress         REAL    NOT NULL DEFAULT 0,
  UNIQUE (user_id, movie_key)
);

CREATE UNIQUE INDEX local_movie_file ON local_movie (user_id, file)
  WHERE file IS NOT NULL;
CREATE INDEX local_movie_added ON local_movie (user_id, added_at DESC);
