package vangogh.localmovies;

import io.vavr.control.Either;
import io.vavr.control.Option;
import vangogh.error.FetchError;
import vangogh.library.PosterCodec;
import vangogh.movie.TmdbMovieService;
import vangogh.storage.Database;
import vangogh.storage.LocalMoviePosterRepository;
import vangogh.storage.UserRepository;

import java.time.Instant;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Shelf posters for My Movies.
 *
 * <p>A row is a local file, not a catalogue entry, so the page has no artwork
 * to show. The row's title is matched against TMDB's film-or-show search, the
 * first result carrying a poster is fetched, and the image is cached as bytes
 * in {@code local_movie_poster}. Reopening the shelf serves the cache without a
 * search; the network is only touched for a row that has never resolved.
 *
 * <p>Everything here is blocking disk/network work and runs on the controller's
 * IO pool, never on the UI thread. A transport failure is not remembered, so a
 * later open retries; a title TMDB answered with no poster is remembered for
 * the session, because a retry would only repeat the same empty answer.
 */
public final class LocalMoviePosters {

    /** Same ceiling as My Lists' cached artwork; a larger image stays session-only. */
    private static final int MAX_POSTER_BYTES = 512 * 1024;

    private final LocalMoviePosterRepository posters;
    private final TmdbMovieService tmdb;
    private final long userId;

    /** Titles TMDB matched nothing for; a session-lifetime negative cache. */
    private final Set<String> misses = ConcurrentHashMap.newKeySet();

    public LocalMoviePosters(Database database, TmdbMovieService tmdb) {
        this.posters = new LocalMoviePosterRepository(database);
        this.tmdb = tmdb;
        this.userId = new UserRepository(database).local()
                .getOrElseThrow(error -> new IllegalStateException(FetchError.uiMessage(error)))
                .id();
    }

    /** The cached poster as a data URI, or {@code None} on a cache miss. */
    public Option<String> cached(String key) {
        return posters.byKey(userId, key)
                .getOrElse(Option.none())
                .map(PosterCodec::dataUri);
    }

    /**
     * The row's poster: the cache first, then a title match that is written back
     * before it is returned. A blank title, an empty search and a fetch failure
     * all leave the card's placeholder in place.
     */
    public Option<String> resolve(String key, String title) {
        Option<String> cached = cached(key);
        if (cached.isDefined() || misses.contains(key)) {
            return cached;
        }
        Either<FetchError, Option<TmdbMovieService.PosterMatch>> matched =
                tmdb.posterMatch(title);
        if (matched.isLeft()) {
            return Option.none();
        }
        Option<TmdbMovieService.PosterMatch> match = matched.get();
        if (match.isEmpty()) {
            misses.add(key);
            return Option.none();
        }
        return tmdb.posterDataUri(match.get().posterUrl())
                .peek(uri -> PosterCodec.decode(uri).peek(poster -> cache(
                        key, match.get().id(), poster.bytes(), poster.mime())));
    }

    private void cache(String key, int tmdbId, byte[] bytes, String mime) {
        if (bytes == null || bytes.length == 0 || bytes.length > MAX_POSTER_BYTES) {
            return;
        }
        posters.write(userId, key, tmdbId, bytes, mime, Instant.now().getEpochSecond());
    }
}
