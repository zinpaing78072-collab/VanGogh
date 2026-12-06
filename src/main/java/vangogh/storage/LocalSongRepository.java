package vangogh.storage;

import io.vavr.collection.List;
import io.vavr.control.Either;
import vangogh.error.FetchError;

import static vangogh.db.Tables.LOCAL_SONG;

/**
 * The local music file index: {@code local_song.uri} is an absolute path on
 * this machine and {@code local_song.user_id} is the user who imported it.
 * Rows are deliberately just paths — tags, covers and durations are read from
 * the files themselves (music-metadata in the page) so a retagged file always
 * shows its current metadata without a schema migration.
 *
 * <p>{@code UNIQUE(user_id, uri)} makes importing the same folder twice
 * idempotent for one user: the second scan inserts nothing and leaves the
 * existing rows alone. Another user may still index the same path.
 */
public final class LocalSongRepository {

    private final Database database;

    public LocalSongRepository(Database database) {
        this.database = database;
    }

    public Either<FetchError, List<String>> list(long userId) {
        return Database.attempt("localSong.list", () -> database.read(context ->
                List.ofAll(context.select(LOCAL_SONG.URI)
                        .from(LOCAL_SONG)
                        .where(LOCAL_SONG.USER_ID.eq((int) userId))
                        .orderBy(LOCAL_SONG.URI.asc())
                        .fetch(LOCAL_SONG.URI))));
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
}
