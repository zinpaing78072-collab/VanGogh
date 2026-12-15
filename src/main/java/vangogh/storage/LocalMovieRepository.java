package vangogh.storage;

import io.vavr.collection.List;
import io.vavr.control.Either;
import io.vavr.control.Option;
import org.jooq.Record;
import vangogh.error.FetchError;
import vangogh.storage.model.LocalMovie;

import static vangogh.db.Tables.LOCAL_MOVIE;

/**
 * The My Movies index: one {@code local_movie} row per user and movie key.
 *
 * <p>The row is metadata plus a reference to a video. {@code folder} and
 * {@code file} are absolute paths, never copies. The partial unique index on
 * {@code (user_id, file)} keeps two rows from claiming the same video while
 * folder rows without a chosen file stay unaffected; a folder can be
 * referenced by several rows because a folder import and a single-file import
 * may meet in the same directory.
 *
 * <p>{@code UNIQUE(user_id, movie_key)} makes adding the same file or folder
 * idempotent; the existing row and its link are left alone.
 */
public final class LocalMovieRepository {

    private final Database database;

    public LocalMovieRepository(Database database) {
        this.database = database;
    }

    /** Every row for {@code userId}, newest addition first. */
    public Either<FetchError, List<LocalMovie>> list(long userId) {
        return Database.attempt("localMovie.list", () -> database.read(context ->
                List.ofAll(context.selectFrom(LOCAL_MOVIE)
                        .where(LOCAL_MOVIE.USER_ID.eq((int) userId))
                        .orderBy(LOCAL_MOVIE.ADDED_AT.desc(), LOCAL_MOVIE.TITLE.asc())
                        .fetch(LocalMovieRepository::movie))));
    }

    public Either<FetchError, Option<LocalMovie>> find(long userId, String key) {
        return Database.attempt("localMovie.find", () -> database.read(context ->
                Option.of(context.selectFrom(LOCAL_MOVIE)
                                .where(LOCAL_MOVIE.USER_ID.eq((int) userId))
                                .and(LOCAL_MOVIE.MOVIE_KEY.eq(key))
                                .fetchOne())
                        .map(LocalMovieRepository::movie)));
    }

    /** The row already playing {@code file}, if one exists. */
    public Either<FetchError, Option<LocalMovie>> byFile(long userId, String file) {
        return Database.attempt("localMovie.byFile", () -> database.read(context ->
                Option.of(context.selectFrom(LOCAL_MOVIE)
                                .where(LOCAL_MOVIE.USER_ID.eq((int) userId))
                                .and(LOCAL_MOVIE.FILE.eq(file))
                                .fetchOne())
                        .map(LocalMovieRepository::movie)));
    }

    /** A plain film row; {@code kind} defaults to {@link LocalMovie#MOVIE}. */
    public Either<FetchError, Integer> add(long userId, String key, String title,
                                           String folder, String file, long now) {
        return add(userId, key, title, folder, file, LocalMovie.MOVIE, now);
    }

    /**
     * Inserts the row unless this user already has its key. A file or folder
     * import arrives already linked, so {@code folder}/{@code file} are written
     * in the same insert, together with the shelf layout.
     */
    public Either<FetchError, Integer> add(long userId, String key, String title,
                                           String folder, String file, String kind,
                                           long now) {
        return Database.attempt("localMovie.add", () -> database.write(context ->
                context.insertInto(LOCAL_MOVIE)
                        .set(LOCAL_MOVIE.USER_ID, (int) userId)
                        .set(LOCAL_MOVIE.MOVIE_KEY, key)
                        .set(LOCAL_MOVIE.TITLE, title)
                        .set(LOCAL_MOVIE.FOLDER, folder)
                        .set(LOCAL_MOVIE.FILE, file)
                        .set(LOCAL_MOVIE.KIND, kind)
                        .set(LOCAL_MOVIE.ADDED_AT, (int) now)
                        .onConflict(LOCAL_MOVIE.USER_ID, LOCAL_MOVIE.MOVIE_KEY)
                        .doNothing()
                        .execute()));
    }

    /** Points one row at a folder and the video selected inside it. */
    public Either<FetchError, Integer> link(long userId, String key,
                                            String folder, String file) {
        return Database.attempt("localMovie.link", () -> database.write(context ->
                context.update(LOCAL_MOVIE)
                        .set(LOCAL_MOVIE.FOLDER, folder)
                        .set(LOCAL_MOVIE.FILE, file)
                        .where(LOCAL_MOVIE.USER_ID.eq((int) userId))
                        .and(LOCAL_MOVIE.MOVIE_KEY.eq(key))
                        .execute()));
    }

    /** Switches the shelf between a film and a series. */
    public Either<FetchError, Integer> setKind(long userId, String key, String kind) {
        return Database.attempt("localMovie.setKind", () -> database.write(context ->
                context.update(LOCAL_MOVIE)
                        .set(LOCAL_MOVIE.KIND, kind)
                        .where(LOCAL_MOVIE.USER_ID.eq((int) userId))
                        .and(LOCAL_MOVIE.MOVIE_KEY.eq(key))
                        .execute()));
    }

    /** Makes one video the one the player opens. */
    public Either<FetchError, Integer> setFile(long userId, String key, String file) {
        return Database.attempt("localMovie.setFile", () -> database.write(context ->
                context.update(LOCAL_MOVIE)
                        .set(LOCAL_MOVIE.FILE, file)
                        .where(LOCAL_MOVIE.USER_ID.eq((int) userId))
                        .and(LOCAL_MOVIE.MOVIE_KEY.eq(key))
                        .execute()));
    }

    /**
     * Records the position the player last showed; progress is derived here.
     * A duration of 0 means the player never measured the file, so there is
     * nothing to divide by: the write is skipped and the row keeps its last
     * known position rather than a meaningless 0/duration pair.
     */
    public Either<FetchError, Integer> saveProgress(long userId, String key,
                                                    int position, int duration, long now) {
        if (duration <= 0) {
            return Either.right(0);
        }
        int safeDuration = duration;
        int safePosition = Math.max(0, Math.min(position, safeDuration));
        double progress = Math.min(1.0, (double) safePosition / safeDuration);
        return Database.attempt("localMovie.saveProgress", () -> database.write(context ->
                context.update(LOCAL_MOVIE)
                        .set(LOCAL_MOVIE.LAST_WATCHED_AT, (int) now)
                        .set(LOCAL_MOVIE.POSITION_SECONDS, safePosition)
                        .set(LOCAL_MOVIE.DURATION_SECONDS, safeDuration)
                        .set(LOCAL_MOVIE.PROGRESS, (float) progress)
                        .where(LOCAL_MOVIE.USER_ID.eq((int) userId))
                        .and(LOCAL_MOVIE.MOVIE_KEY.eq(key))
                        .execute()));
    }

    /**
     * Mirrors an episode's stored watch state onto the row, without stamping a
     * new watch time. Selecting an episode that was never played must clear the
     * row's progress, so unlike {@link #saveProgress} a zero duration still
     * writes.
     */
    public Either<FetchError, Integer> restoreProgress(long userId, String key,
                                                       int position, int duration,
                                                       long lastWatchedAt) {
        int safeDuration = Math.max(0, duration);
        int safePosition = Math.max(0, Math.min(position, safeDuration));
        double progress = safeDuration == 0 ? 0.0 : (double) safePosition / safeDuration;
        return Database.attempt("localMovie.restoreProgress", () -> database.write(context ->
                context.update(LOCAL_MOVIE)
                        .set(LOCAL_MOVIE.LAST_WATCHED_AT, (int) lastWatchedAt)
                        .set(LOCAL_MOVIE.POSITION_SECONDS, safePosition)
                        .set(LOCAL_MOVIE.DURATION_SECONDS, safeDuration)
                        .set(LOCAL_MOVIE.PROGRESS, (float) progress)
                        .where(LOCAL_MOVIE.USER_ID.eq((int) userId))
                        .and(LOCAL_MOVIE.MOVIE_KEY.eq(key))
                        .execute()));
    }

    /** Drops the row; the video on disk is untouched. */
    public Either<FetchError, Integer> remove(long userId, String key) {
        return Database.attempt("localMovie.remove", () -> database.write(context ->
                context.deleteFrom(LOCAL_MOVIE)
                        .where(LOCAL_MOVIE.USER_ID.eq((int) userId))
                        .and(LOCAL_MOVIE.MOVIE_KEY.eq(key))
                        .execute()));
    }

    public Either<FetchError, Integer> clear(long userId) {
        return Database.attempt("localMovie.clear", () -> database.write(context ->
                context.deleteFrom(LOCAL_MOVIE)
                        .where(LOCAL_MOVIE.USER_ID.eq((int) userId))
                        .execute()));
    }

    private static LocalMovie movie(Record record) {
        return new LocalMovie(
                record.get(LOCAL_MOVIE.MOVIE_KEY),
                record.get(LOCAL_MOVIE.TITLE),
                record.get(LOCAL_MOVIE.FOLDER),
                record.get(LOCAL_MOVIE.FILE),
                kind(record.get(LOCAL_MOVIE.KIND)),
                number(record.get(LOCAL_MOVIE.ADDED_AT)),
                number(record.get(LOCAL_MOVIE.LAST_WATCHED_AT)),
                number(record.get(LOCAL_MOVIE.POSITION_SECONDS)),
                number(record.get(LOCAL_MOVIE.DURATION_SECONDS)),
                decimal(record.get(LOCAL_MOVIE.PROGRESS)));
    }

    private static String kind(String value) {
        return LocalMovie.SERIES.equals(value) ? LocalMovie.SERIES : LocalMovie.MOVIE;
    }

    private static int number(Integer value) {
        return value == null ? 0 : value;
    }

    private static double decimal(Number value) {
        return value == null ? 0.0 : value.doubleValue();
    }
}
