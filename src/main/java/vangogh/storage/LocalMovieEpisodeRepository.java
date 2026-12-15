package vangogh.storage;

import io.vavr.collection.List;
import io.vavr.control.Either;
import org.jooq.Record;
import vangogh.error.FetchError;
import vangogh.storage.model.LocalMovieEpisode;

import static vangogh.db.Tables.LOCAL_MOVIE_EPISODE;

/**
 * The episode index of a TV-series row: one {@code local_movie_episode} row per
 * video in the series.
 *
 * <p>{@link #saveAll} is the one write the service uses when a folder is indexed
 * or dropped videos are added: every path in the set is inserted or renumbered,
 * every path outside it is deleted, and each existing row keeps its watch
 * progress. That makes re-indexing a folder idempotent without throwing away
 * what the user already watched.
 */
public final class LocalMovieEpisodeRepository {

    private final Database database;

    public LocalMovieEpisodeRepository(Database database) {
        this.database = database;
    }

    /** Every episode of one row, in display order. */
    public Either<FetchError, List<LocalMovieEpisode>> list(long userId, String key) {
        return Database.attempt("localMovieEpisode.list", () -> database.read(context ->
                List.ofAll(context.selectFrom(LOCAL_MOVIE_EPISODE)
                        .where(LOCAL_MOVIE_EPISODE.USER_ID.eq((int) userId))
                        .and(LOCAL_MOVIE_EPISODE.MOVIE_KEY.eq(key))
                        .orderBy(LOCAL_MOVIE_EPISODE.ORDINAL.asc(),
                                LOCAL_MOVIE_EPISODE.PATH.asc())
                        .fetch(LocalMovieEpisodeRepository::episode))));
    }

    /**
     * Makes {@code episodes} the row's whole episode set. An existing path keeps
     * its progress and added time; only its title and order are refreshed.
     */
    public Either<FetchError, Integer> saveAll(long userId, String key,
                                               List<LocalMovieEpisode> episodes) {
        return Database.attempt("localMovieEpisode.saveAll", () -> database.write(context -> {
            java.util.List<String> paths = episodes.map(LocalMovieEpisode::path).toJavaList();
            var remove = context.deleteFrom(LOCAL_MOVIE_EPISODE)
                    .where(LOCAL_MOVIE_EPISODE.USER_ID.eq((int) userId))
                    .and(LOCAL_MOVIE_EPISODE.MOVIE_KEY.eq(key));
            if (!paths.isEmpty()) {
                remove = remove.and(LOCAL_MOVIE_EPISODE.PATH.notIn(paths));
            }
            int changed = remove.execute();
            for (LocalMovieEpisode episode : episodes) {
                changed += context.insertInto(LOCAL_MOVIE_EPISODE)
                        .set(LOCAL_MOVIE_EPISODE.USER_ID, (int) userId)
                        .set(LOCAL_MOVIE_EPISODE.MOVIE_KEY, key)
                        .set(LOCAL_MOVIE_EPISODE.PATH, episode.path())
                        .set(LOCAL_MOVIE_EPISODE.TITLE, episode.title())
                        .set(LOCAL_MOVIE_EPISODE.ORDINAL, episode.ordinal())
                        .set(LOCAL_MOVIE_EPISODE.ADDED_AT, (int) episode.addedAt())
                        .onConflict(LOCAL_MOVIE_EPISODE.USER_ID,
                                LOCAL_MOVIE_EPISODE.MOVIE_KEY,
                                LOCAL_MOVIE_EPISODE.PATH)
                        .doUpdate()
                        .set(LOCAL_MOVIE_EPISODE.TITLE, episode.title())
                        .set(LOCAL_MOVIE_EPISODE.ORDINAL, episode.ordinal())
                        .execute();
            }
            return changed;
        }));
    }

    /**
     * Records the position the player last showed for one episode. A zero
     * duration means the webview never measured the file, so nothing is written.
     */
    public Either<FetchError, Integer> saveProgress(long userId, String key, String path,
                                                    int position, int duration, long now) {
        if (duration <= 0) {
            return Either.right(0);
        }
        int safeDuration = duration;
        int safePosition = Math.max(0, Math.min(position, safeDuration));
        double progress = Math.min(1.0, (double) safePosition / safeDuration);
        return Database.attempt("localMovieEpisode.saveProgress", () -> database.write(context ->
                context.update(LOCAL_MOVIE_EPISODE)
                        .set(LOCAL_MOVIE_EPISODE.LAST_WATCHED_AT, (int) now)
                        .set(LOCAL_MOVIE_EPISODE.POSITION_SECONDS, safePosition)
                        .set(LOCAL_MOVIE_EPISODE.DURATION_SECONDS, safeDuration)
                        .set(LOCAL_MOVIE_EPISODE.PROGRESS, (float) progress)
                        .where(LOCAL_MOVIE_EPISODE.USER_ID.eq((int) userId))
                        .and(LOCAL_MOVIE_EPISODE.MOVIE_KEY.eq(key))
                        .and(LOCAL_MOVIE_EPISODE.PATH.eq(path))
                        .execute()));
    }

    /** Drops every episode of a row; removing a movie calls this explicitly. */
    public Either<FetchError, Integer> removeAll(long userId, String key) {
        return Database.attempt("localMovieEpisode.removeAll", () -> database.write(context ->
                context.deleteFrom(LOCAL_MOVIE_EPISODE)
                        .where(LOCAL_MOVIE_EPISODE.USER_ID.eq((int) userId))
                        .and(LOCAL_MOVIE_EPISODE.MOVIE_KEY.eq(key))
                        .execute()));
    }

    private static LocalMovieEpisode episode(Record record) {
        return new LocalMovieEpisode(
                record.get(LOCAL_MOVIE_EPISODE.PATH),
                record.get(LOCAL_MOVIE_EPISODE.TITLE),
                number(record.get(LOCAL_MOVIE_EPISODE.ORDINAL)),
                number(record.get(LOCAL_MOVIE_EPISODE.ADDED_AT)),
                number(record.get(LOCAL_MOVIE_EPISODE.LAST_WATCHED_AT)),
                number(record.get(LOCAL_MOVIE_EPISODE.POSITION_SECONDS)),
                number(record.get(LOCAL_MOVIE_EPISODE.DURATION_SECONDS)),
                decimal(record.get(LOCAL_MOVIE_EPISODE.PROGRESS)));
    }

    private static int number(Integer value) {
        return value == null ? 0 : value;
    }

    private static double decimal(Number value) {
        return value == null ? 0.0 : value.doubleValue();
    }
}
