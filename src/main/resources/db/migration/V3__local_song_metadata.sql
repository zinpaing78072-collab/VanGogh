-- Local song metadata. The page still owns tag parsing (music-metadata), but
-- it now saves the values it read once, so a later launch builds My Music from
-- local_song instead of opening every file again.
--
-- tags_read_at is the epoch second of the last successful read. It stays 0 for
-- rows created before this migration and for files whose tags could not be
-- parsed: the page reads those files and fills the row in. A NULL tag column
-- therefore means "the file has no such tag", never "not read yet".
--
-- folder is the parent path of uri. It is derived on the Java side and stored
-- so the Folders view can group without a path split in the page.
ALTER TABLE local_song ADD COLUMN title         TEXT;
ALTER TABLE local_song ADD COLUMN artist        TEXT;
ALTER TABLE local_song ADD COLUMN album         TEXT;
ALTER TABLE local_song ADD COLUMN album_artist  TEXT;
ALTER TABLE local_song ADD COLUMN genre         TEXT;
ALTER TABLE local_song ADD COLUMN year          INTEGER;
ALTER TABLE local_song ADD COLUMN duration_ms   INTEGER;
ALTER TABLE local_song ADD COLUMN track_no      INTEGER;
ALTER TABLE local_song ADD COLUMN folder        TEXT;
ALTER TABLE local_song ADD COLUMN tags_read_at  INTEGER NOT NULL DEFAULT 0;
