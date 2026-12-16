package vangogh.storage;

import io.vavr.control.Either;
import io.vavr.control.Option;
import vangogh.error.FetchError;
import vangogh.storage.model.MoviePoster;

import static vangogh.db.Tables.LOCAL_MOVIE_POSTER;

/**
 * The shelf poster cache for My Movies.
 *
 * <p>A local row has no artwork of its own, so the page's title match against
 * TMDB is cached here as the matched poster URL and its MIME type; the image
 * bytes are saved beside it in {@code ~/.van-gogh/my-movie-posters}. Reads and
 * writes stay on the controller's IO pool — the card artwork is asynchronous
 * like every other poster stream — and {@link Database} serializes them with
 * the UI thread's writes.
 */
public final class LocalMoviePosterRepository {

    private final Database database;

    public LocalMoviePosterRepository(Database database) {
        this.database = database;
    }

    /** The cached poster reference for one row, or {@code None} when it never resolved. */
    public Either<FetchError, Option<MoviePoster>> byKey(long userId, String key) {
        return Database.attempt("localMoviePoster.byKey", () -> database.read(context ->
                Option.of(context.select(LOCAL_MOVIE_POSTER.TMDB_ID,
                                LOCAL_MOVIE_POSTER.POSTER_URL,
                                LOCAL_MOVIE_POSTER.POSTER_MIME)
                                .from(LOCAL_MOVIE_POSTER)
                                .where(LOCAL_MOVIE_POSTER.USER_ID.eq((int) userId))
                                .and(LOCAL_MOVIE_POSTER.MOVIE_KEY.eq(key))
                                .fetchOne())
                        .map(row -> new MoviePoster(
                                row.get(LOCAL_MOVIE_POSTER.TMDB_ID) == null
                                        ? 0
                                        : row.get(LOCAL_MOVIE_POSTER.TMDB_ID),
                                row.get(LOCAL_MOVIE_POSTER.POSTER_URL),
                                row.get(LOCAL_MOVIE_POSTER.POSTER_MIME)))));
    }

    /**
     * Inserts or replaces the row's poster reference. The TMDB id is kept
     * beside the URL and MIME so a wrong match can be recognised later without
     * opening the image file.
     */
    public Either<FetchError, Boolean> write(long userId, String key, int tmdbId,
                                             String url, String mime, long now) {
        return Database.attempt("localMoviePoster.write", () -> database.write(context ->
                context.insertInto(LOCAL_MOVIE_POSTER)
                        .set(LOCAL_MOVIE_POSTER.USER_ID, (int) userId)
                        .set(LOCAL_MOVIE_POSTER.MOVIE_KEY, key)
                        .set(LOCAL_MOVIE_POSTER.TMDB_ID, tmdbId)
                        .set(LOCAL_MOVIE_POSTER.POSTER_URL, url)
                        .set(LOCAL_MOVIE_POSTER.POSTER_MIME, mime)
                        .set(LOCAL_MOVIE_POSTER.UPDATED_AT, (int) now)
                        .onConflict(LOCAL_MOVIE_POSTER.USER_ID, LOCAL_MOVIE_POSTER.MOVIE_KEY)
                        .doUpdate()
                        .set(LOCAL_MOVIE_POSTER.TMDB_ID, tmdbId)
                        .set(LOCAL_MOVIE_POSTER.POSTER_URL, url)
                        .set(LOCAL_MOVIE_POSTER.POSTER_MIME, mime)
                        .set(LOCAL_MOVIE_POSTER.UPDATED_AT, (int) now)
                        .execute() > 0));
    }
}
