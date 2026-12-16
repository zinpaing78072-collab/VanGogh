-- My Books metadata normalized to third normal form. Repeated author names and
-- folder paths move out of local_book into per-user lookup tables; author uses
-- its own local_author table while folder reuses the local_folder table already
-- created for local songs. local_book keeps the book itself and foreign keys
-- to the shared values.
--
-- An empty author ('') is "no author" and references no local_author row;
-- reads keep returning ''. folder stays NULL until linked. Existing rows are
-- backfilled before the old text columns are dropped.

CREATE TABLE local_author (
  local_author_id INTEGER PRIMARY KEY,
  user_id         INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  name            TEXT    NOT NULL,
  UNIQUE (user_id, name)
);

INSERT OR IGNORE INTO local_author (user_id, name)
SELECT DISTINCT user_id, author FROM local_book
WHERE author IS NOT NULL AND author <> '';

INSERT OR IGNORE INTO local_folder (user_id, path)
SELECT DISTINCT user_id, folder FROM local_book WHERE folder IS NOT NULL;

ALTER TABLE local_book RENAME TO local_book_legacy;

CREATE TABLE local_book (
  local_book_id INTEGER PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  book_key      TEXT    NOT NULL,
  title         TEXT    NOT NULL,
  author_id     INTEGER REFERENCES local_author(local_author_id) ON DELETE SET NULL,
  year          INTEGER NOT NULL DEFAULT 0,
  cover_url     TEXT    NOT NULL DEFAULT '',
  folder_id     INTEGER REFERENCES local_folder(local_folder_id) ON DELETE SET NULL,
  file          TEXT,
  added_at      INTEGER NOT NULL,
  last_read_at  INTEGER NOT NULL DEFAULT 0,
  last_page     INTEGER NOT NULL DEFAULT 0,
  page_count    INTEGER NOT NULL DEFAULT 0,
  progress      REAL    NOT NULL DEFAULT 0,
  UNIQUE (user_id, book_key)
);

INSERT INTO local_book (
  local_book_id, user_id, book_key, title, author_id, year, cover_url,
  folder_id, file, added_at, last_read_at, last_page, page_count, progress
)
SELECT b.local_book_id, b.user_id, b.book_key, b.title,
       a.local_author_id,
       b.year, b.cover_url,
       f.local_folder_id,
       b.file, b.added_at, b.last_read_at, b.last_page, b.page_count, b.progress
FROM local_book_legacy b
LEFT JOIN local_author a
  ON a.user_id = b.user_id AND a.name = b.author
LEFT JOIN local_folder f
  ON f.user_id = b.user_id AND f.path = b.folder;

DROP TABLE local_book_legacy;

CREATE UNIQUE INDEX local_book_file ON local_book (user_id, file)
  WHERE file IS NOT NULL;
CREATE INDEX local_book_added ON local_book (user_id, added_at DESC);
