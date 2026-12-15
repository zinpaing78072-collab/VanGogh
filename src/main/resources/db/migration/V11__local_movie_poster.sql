-- My Movies: the shelf poster a row's title resolved to on TMDB.
--
-- A local row is a file on disk, not a catalogue entry, so it has no artwork
-- of its own. The card's poster therefore comes from a title match: the first
-- TMDB search result that carries a poster is fetched once and cached here as
-- bytes. Opening the shelf later reads this table instead of searching again,
-- so a re-render and a relaunch both cost no network.
--
-- tmdb_id records the film or show the title matched (0 when TMDB answered
-- without an id), and updated_at is epoch seconds. The composite foreign key
-- rides on local_movie's UNIQUE(user_id, movie_key), so dropping a row drops
-- its cached poster even without an explicit delete.

CREATE TABLE local_movie_poster (
  user_id     INTEGER NOT NULL,
  movie_key   TEXT    NOT NULL,
  tmdb_id     INTEGER NOT NULL DEFAULT 0,
  poster      BLOB    NOT NULL,
  poster_mime TEXT    NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, movie_key),
  FOREIGN KEY (user_id, movie_key)
    REFERENCES local_movie (user_id, movie_key) ON DELETE CASCADE
);
