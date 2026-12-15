-- My Games: total playtime, tracked per row.
--
-- playtime_seconds accumulates while a game launched from My Games is running.
-- It is written in small increments (and once more when the process exits), so
-- closing the app mid-session keeps all but the last flush interval. A row that
-- has never run stays 0, which the page reads as "no playtime yet" rather than
-- a timestamp.
ALTER TABLE local_game ADD COLUMN playtime_seconds INTEGER NOT NULL DEFAULT 0;
