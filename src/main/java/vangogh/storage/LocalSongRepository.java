package vangogh.storage;

import io.vavr.collection.List;
import io.vavr.control.Either;
import org.jooq.Record;
import vangogh.error.FetchError;
import vangogh.storage.model.LocalSong;
import vangogh.storage.model.LocalSongTags;

import java.nio.file.Path;

import static vangogh.db.Tables.LOCAL_SONG;

/**
 * The local music file index: {@code local_song.uri} is an absolute path on
 * this machine and {@code local_song.user_id} is the user who imported it.
 *
 * <p>Rows start as just a path. The page reads the file's tags with
 * music-metadata and saves them through {@link #saveTags}, so a later launch
 * builds My Music from these columns without reopening every file.
 * {@code tags_read_at} records whether that read happened; 0 means the page
 * still has to read the file. Editing a tag in another app therefore does not
 * show up until the page reads and saves that file again.
 *
 * <p>{@code UNIQUE(user_id, uri)} makes importing the same folder twice
 * idempotent for one user: the second scan inserts nothing and leaves the
 * existing rows (and their cached tags) alone. Another user may still index the
 * same path. Metadata is a cache, not an identity: two files with the same tags
 * remain two rows.
 */
public final class LocalSongRepository {

    private final Database database;

    public LocalSongRepository(Database database) {
        this.database = database;
    }

    /** Every indexed row for {@code userId}, ordered by path. */
    public Either<FetchError, List<LocalSong>> list(long userId) {
        return Database.attempt("localSong.list", () -> database.read(context ->
                List.ofAll(context.selectFrom(LOCAL_SONG)
                        .where(LOCAL_SONG.USER_ID.eq((int) userId))
                        .orderBy(LOCAL_SONG.URI.asc())
                        .fetch(LocalSongRepository::song))));
    }

    /** Inserts every path that is not already indexed for {@code userId}. */
    public Either<FetchError, Integer> addAll(long userId, List<String> uris) {
        return Database.attempt("localSong.addAll", () -> database.write(context -> {
            int inserted = 0;
            for (String uri : uris) {
                inserted += context.insertInto(LOCAL_SONG)
                        .set(LOCAL_SONG.USER_ID, (int) userId)
                        .set(LOCAL_SONG.URI, uri)
                        .onConflict(LOCAL_SONG.USER_ID, LOCAL_SONG.URI)
                        .doNothing()
                        .execute();
            }
            return inserted;
        }));
    }

    /**
     * Writes the tags the page read, in one transaction. A URI that is not
     * indexed for this user updates nothing and is not an error: the row may
     * have been removed while the page was reading.
     */
    public Either<FetchError, Integer> saveTags(
            long userId, List<LocalSongTags> tags, long readAt) {
        return Database.attempt("localSong.saveTags", () -> database.write(context -> {
            int updated = 0;
            for (LocalSongTags tag : tags) {
                if (tag == null || tag.uri() == null || tag.uri().isBlank()) {
                    continue;
                }
                updated += context.update(LOCAL_SONG)
                        .set(LOCAL_SONG.TITLE, tag.title())
                        .set(LOCAL_SONG.ARTIST, tag.artist())
                        .set(LOCAL_SONG.ALBUM, tag.album())
                        .set(LOCAL_SONG.ALBUM_ARTIST, tag.albumArtist())
                        .set(LOCAL_SONG.GENRE, tag.genre())
                        .set(LOCAL_SONG.YEAR, tag.year())
                        .set(LOCAL_SONG.DURATION_MS, tag.durationMs())
                        .set(LOCAL_SONG.TRACK_NO, tag.trackNo())
                        .set(LOCAL_SONG.FOLDER, folderOf(tag.uri()))
                        .set(LOCAL_SONG.TAGS_READ_AT, (int) readAt)
                        .where(LOCAL_SONG.USER_ID.eq((int) userId))
                        .and(LOCAL_SONG.URI.eq(tag.uri()))
                        .execute();
            }
            return updated;
        }));
    }

    public Either<FetchError, Integer> remove(long userId, String uri) {
        return Database.attempt("localSong.remove", () -> database.write(context ->
                context.deleteFrom(LOCAL_SONG)
                        .where(LOCAL_SONG.USER_ID.eq((int) userId))
                        .and(LOCAL_SONG.URI.eq(uri))
                        .execute()));
    }

    public Either<FetchError, Integer> clear(long userId) {
        return Database.attempt("localSong.clear", () -> database.write(context ->
                context.deleteFrom(LOCAL_SONG)
                        .where(LOCAL_SONG.USER_ID.eq((int) userId))
                        .execute()));
    }

    private static LocalSong song(Record record) {
        return new LocalSong(
                record.get(LOCAL_SONG.URI),
                record.get(LOCAL_SONG.TITLE),
                record.get(LOCAL_SONG.ARTIST),
                record.get(LOCAL_SONG.ALBUM),
                record.get(LOCAL_SONG.ALBUM_ARTIST),
                record.get(LOCAL_SONG.GENRE),
                number(record.get(LOCAL_SONG.YEAR)),
                number(record.get(LOCAL_SONG.DURATION_MS)),
                number(record.get(LOCAL_SONG.TRACK_NO)),
                record.get(LOCAL_SONG.FOLDER),
                number(record.get(LOCAL_SONG.TAGS_READ_AT)));
    }

    private static int number(Integer value) {
        return value == null ? 0 : value;
    }

    /** The parent path, derived rather than trusted from the page. */
    private static String folderOf(String uri) {
        try {
            Path parent = Path.of(uri).toAbsolutePath().normalize().getParent();
            return parent == null ? "" : parent.toString();
        } catch (RuntimeException badPath) {
            return "";
        }
    }
}
