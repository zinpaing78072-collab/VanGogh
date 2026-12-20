-- My Music browses tags by album only: the Artists, Genres and Folders lanes
-- are gone from the page, so the genre lookup earns nothing. local_song drops
-- its genre_id foreign key and local_genre is removed.
--
-- local_artist stays: local_album.album_artist_id references it and the album
-- card prints the album artist. local_folder stays too: V14 made My Books share
-- it (local_book.folder_id), so it is not My Music's table to drop.

ALTER TABLE local_song RENAME TO local_song_legacy;

CREATE TABLE local_song (
  local_song_id INTEGER PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  uri           TEXT    NOT NULL,
  title         TEXT,
  artist_id     INTEGER REFERENCES local_artist(local_artist_id) ON DELETE SET NULL,
  album_id      INTEGER REFERENCES local_album(local_album_id) ON DELETE SET NULL,
  duration_ms   INTEGER,
  track_no      INTEGER,
  folder_id     INTEGER REFERENCES local_folder(local_folder_id) ON DELETE SET NULL,
  tags_read_at  INTEGER NOT NULL DEFAULT 0,
  UNIQUE (user_id, uri)
);

INSERT INTO local_song (
  local_song_id, user_id, uri, title, artist_id, album_id,
  duration_ms, track_no, folder_id, tags_read_at
)
SELECT local_song_id, user_id, uri, title, artist_id, album_id,
       duration_ms, track_no, folder_id, tags_read_at
FROM local_song_legacy;

DROP TABLE local_song_legacy;

DROP TABLE local_genre;
