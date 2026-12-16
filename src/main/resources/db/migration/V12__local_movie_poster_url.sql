-- My Movies: keep the TMDB poster URL on the row; the image itself lives as a
-- file under ~/.van-gogh/my-movie-posters so the database no longer holds art
-- bytes for local movies.
--
-- The old table was only a re-fetchable cache, so dropping it loses nothing
-- but speed: the next shelf open re-resolves the title and writes the file and
-- URL back. The composite foreign key still rides on local_movie's
-- UNIQUE(user_id, movie_key) so dropping a row drops its URL row.

DROP TABLE local_movie_poster;

CREATE TABLE local_movie_poster (
  user_id     INTEGER NOT NULL,
  movie_key   TEXT    NOT NULL,
  tmdb_id     INTEGER NOT NULL DEFAULT 0,
  poster_url  TEXT    NOT NULL,
  poster_mime TEXT    NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, movie_key),
  FOREIGN KEY (user_id, movie_key)
    REFERENCES local_movie (user_id, movie_key) ON DELETE CASCADE
);
