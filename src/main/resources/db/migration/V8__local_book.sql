-- My Books: local PDFs, referenced where they live.
--
-- A row can exist before a file is chosen: a book added from the Books form
-- keeps its catalogue title and artwork while folder and file stay NULL, so
-- the page can show it in "Needs a file" until the user links one.
--
-- folder is the absolute folder a row reads from and file is the absolute PDF
-- inside it. file is what the PDF.js reader opens; a folder row may hold many
-- PDFs and the dropdown switches file. Neither path is copied into the app
-- directory. book_key is openlibrary:<workKey> for a catalogue add,
-- file:<path> for a single picked PDF, or folder:<path> for a folder import,
-- which makes every add route idempotent for one user.
--
-- The partial unique index stops two rows claiming the same PDF while leaving
-- every unlinked row (file NULL) alone. A folder can be referenced by more
-- than one row, so it is not unique.
--
-- Reading state is a cache of the page the reader last showed: progress is
-- page / page_count in 0..1, and last_read_at is epoch seconds (0 = never).

CREATE TABLE local_book (
  local_book_id INTEGER PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  book_key      TEXT    NOT NULL,
  title         TEXT    NOT NULL,
  author        TEXT    NOT NULL DEFAULT '',
  year          INTEGER NOT NULL DEFAULT 0,
  cover_url     TEXT    NOT NULL DEFAULT '',
  folder        TEXT,
  file          TEXT,
  added_at      INTEGER NOT NULL,
  last_read_at  INTEGER NOT NULL DEFAULT 0,
  last_page     INTEGER NOT NULL DEFAULT 0,
  page_count    INTEGER NOT NULL DEFAULT 0,
  progress      REAL    NOT NULL DEFAULT 0,
  UNIQUE (user_id, book_key)
);

CREATE UNIQUE INDEX local_book_file ON local_book (user_id, file)
  WHERE file IS NOT NULL;
CREATE INDEX local_book_added ON local_book (user_id, added_at DESC);
