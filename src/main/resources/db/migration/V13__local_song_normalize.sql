-- Local song metadata normalized to third normal form. The repeated tag text
-- on local_song (artist, album artist, album, genre, folder) moves into
-- per-user lookup tables; local_song keeps only the song itself and foreign
-- keys to the shared values.
--
-- Lookup rows are scoped to the user and shared by every song carrying the
-- same value. NULL on a legacy song means the file had no such tag (or its
-- tags were never read), so it references no lookup row. Existing rows are
-- backfilled before the old columns are dropped.

CREATE TABLE local_artist (
  local_artist_id INTEGER PRIMARY KEY,
  user_id         INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  name            TEXT    NOT NULL,
  UNIQUE (user_id, name)
);

CREATE TABLE local_album (
  local_album_id  INTEGER PRIMARY KEY,
  user_id         INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  title           TEXT    NOT NULL,
  album_artist_id INTEGER REFERENCES local_artist(local_artist_id) ON DELETE SET NULL,
  year            INTEGER NOT NULL DEFAULT 0,
  UNIQUE (user_id, title, album_artist_id, year)
);

CREATE TABLE local_genre (
  local_genre_id INTEGER PRIMARY KEY,
  user_id        INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  name           TEXT    NOT NULL,
  UNIQUE (user_id, name)
);

CREATE TABLE local_folder (
  local_folder_id INTEGER PRIMARY KEY,
  user_id         INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  path            TEXT    NOT NULL,
  UNIQUE (user_id, path)
);

INSERT OR IGNORE INTO local_artist (user_id, name)
SELECT DISTINCT user_id, artist FROM local_song WHERE artist IS NOT NULL;

INSERT OR IGNORE INTO local_artist (user_id, name)
SELECT DISTINCT user_id, album_artist FROM local_song WHERE album_artist IS NOT NULL;

INSERT OR IGNORE INTO local_genre (user_id, name)
SELECT DISTINCT user_id, genre FROM local_song WHERE genre IS NOT NULL;

INSERT OR IGNORE INTO local_folder (user_id, path)
SELECT DISTINCT user_id, folder FROM local_song WHERE folder IS NOT NULL;

INSERT OR IGNORE INTO local_album (user_id, title, album_artist_id, year)
SELECT DISTINCT s.user_id, s.album,
       (SELECT a.local_artist_id FROM local_artist a
         WHERE a.user_id = s.user_id
           AND a.name = COALESCE(s.album_artist, s.artist)
         LIMIT 1),
       COALESCE(s.year, 0)
FROM local_song s
WHERE s.album IS NOT NULL;

ALTER TABLE local_song RENAME TO local_song_legacy;

CREATE TABLE local_song (
  local_song_id INTEGER PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  uri           TEXT    NOT NULL,
  title         TEXT,
  artist_id     INTEGER REFERENCES local_artist(local_artist_id) ON DELETE SET NULL,
  album_id      INTEGER REFERENCES local_album(local_album_id) ON DELETE SET NULL,
  genre_id      INTEGER REFERENCES local_genre(local_genre_id) ON DELETE SET NULL,
  duration_ms   INTEGER,
  track_no      INTEGER,
  folder_id     INTEGER REFERENCES local_folder(local_folder_id) ON DELETE SET NULL,
  tags_read_at  INTEGER NOT NULL DEFAULT 0,
  UNIQUE (user_id, uri)
);

INSERT INTO local_song (
  local_song_id, user_id, uri, title, artist_id, album_id, genre_id,
  duration_ms, track_no, folder_id, tags_read_at
)
SELECT s.local_song_id, s.user_id, s.uri, s.title,
       ar.local_artist_id,
       al.local_album_id,
       g.local_genre_id,
       s.duration_ms, s.track_no,
       f.local_folder_id,
       s.tags_read_at
FROM local_song_legacy s
LEFT JOIN local_artist ar
  ON ar.user_id = s.user_id AND ar.name = s.artist
LEFT JOIN local_artist aa
  ON aa.user_id = s.user_id AND aa.name = COALESCE(s.album_artist, s.artist)
LEFT JOIN local_album al
  ON al.user_id = s.user_id AND al.title = s.album
 AND al.year = COALESCE(s.year, 0)
 AND ((al.album_artist_id = aa.local_artist_id)
      OR (al.album_artist_id IS NULL AND aa.local_artist_id IS NULL))
LEFT JOIN local_genre g
  ON g.user_id = s.user_id AND g.name = s.genre
LEFT JOIN local_folder f
  ON f.user_id = s.user_id AND f.path = s.folder;

DROP TABLE local_song_legacy;
