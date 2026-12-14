-- My Movies: a row can be a film or a TV series.
--
-- kind is the shelf layout: 'movie' keeps today's page (one video with a
-- dropdown for the other videos beside it), 'series' paints the watch page with
-- an episode rail. Existing rows default to 'movie', so the migration never
-- changes what a library already opens.
--
-- An episode is one video in a series, with its own watch state. path is the
-- absolute file, referenced in place like a movie's file. ordinal is the
-- display order after a natural sort of the file names, so "Episode 2" sorts
-- before "Episode 10". The composite foreign key rides on the parent's
-- UNIQUE(user_id, movie_key), so dropping a movie drops its episodes even
-- without the explicit delete the repository also performs.
--
-- The per-episode progress columns mirror local_movie's: position / duration in
-- 0..1, last_watched_at in epoch seconds (0 = never). A series row's own
-- progress always mirrors the episode it currently points at.

ALTER TABLE local_movie ADD COLUMN kind TEXT NOT NULL DEFAULT 'movie';

CREATE TABLE local_movie_episode (
  local_movie_episode_id INTEGER PRIMARY KEY,
  user_id                 INTEGER NOT NULL,
  movie_key               TEXT    NOT NULL,
  path                    TEXT    NOT NULL,
  title                   TEXT    NOT NULL,
  ordinal                 INTEGER NOT NULL,
  added_at                INTEGER NOT NULL,
  last_watched_at         INTEGER NOT NULL DEFAULT 0,
  position_seconds        INTEGER NOT NULL DEFAULT 0,
  duration_seconds        INTEGER NOT NULL DEFAULT 0,
  progress                REAL    NOT NULL DEFAULT 0,
  UNIQUE (user_id, movie_key, path),
  FOREIGN KEY (user_id, movie_key)
    REFERENCES local_movie (user_id, movie_key) ON DELETE CASCADE
);

CREATE INDEX local_movie_episode_order
  ON local_movie_episode (user_id, movie_key, ordinal);
