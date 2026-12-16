package vangogh.localmovies;

import io.vavr.control.Either;
import io.vavr.control.Option;
import io.vavr.control.Try;
import vangogh.error.FetchError;
import vangogh.library.PosterCodec;
import vangogh.movie.TmdbMovieService;
import vangogh.storage.Database;
import vangogh.storage.LocalMoviePosterRepository;
import vangogh.storage.UserRepository;
import vangogh.storage.model.MoviePoster;
import vangogh.storage.model.Poster;

import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Shelf posters for My Movies.
 *
 * <p>A row is a local file, not a catalogue entry, so the page has no artwork
 * to show. The row's title is matched against TMDB's film-or-show search, the
 * first result carrying a poster is fetched, and the result is cached in two
 * places: {@code local_movie_poster} stores the TMDB poster URL and MIME, and
 * the image bytes are saved under {@code ~/.van-gogh/my-movie-posters}.
 * Reopening the shelf serves the saved image without a search; the network is
 * only touched for a row that has never resolved or whose saved image is gone.
 *
 * <p>Everything here is blocking disk/network work and runs on the controller's
 * IO pool, never on the UI thread. A transport failure is not remembered, so a
 * later open retries; a title TMDB answered with no poster is remembered for
 * the session, because a retry would only repeat the same empty answer.
 */
public final class LocalMoviePosters {

    /** Same ceiling as My Lists' cached artwork; a larger image stays session-only. */
    private static final int MAX_POSTER_BYTES = 512 * 1024;

    /** The folder under {@code ~/.van-gogh} that holds My Movies' poster files. */
    public static final String POSTER_DIRECTORY = "my-movie-posters";

    private final LocalMoviePosterRepository posters;
    private final TmdbMovieService tmdb;
    private final long userId;
    private final Path directory;

    /** Titles TMDB matched nothing for; a session-lifetime negative cache. */
    private final Set<String> misses = ConcurrentHashMap.newKeySet();

    public LocalMoviePosters(Database database, TmdbMovieService tmdb) {
        this(database, tmdb, defaultDirectory());
    }

    public LocalMoviePosters(Database database, TmdbMovieService tmdb, Path directory) {
        this.posters = new LocalMoviePosterRepository(database);
        this.tmdb = tmdb;
        this.directory = directory.toAbsolutePath().normalize();
        this.userId = new UserRepository(database).local()
                .getOrElseThrow(error -> new IllegalStateException(FetchError.uiMessage(error)))
                .id();
    }

    public static Path defaultDirectory() {
        return Path.of(System.getProperty("user.home"), ".van-gogh", POSTER_DIRECTORY);
    }

    /** The cached poster as a data URI read from its file, or {@code None}. */
    public Option<String> cached(String key) {
        return posters.byKey(userId, key)
                .getOrElse(Option.none())
                .flatMap(stored -> readPoster(key, stored.mime()));
    }

    /**
     * The row's poster: the saved image first, then the stored URL if the file
     * went missing, then a fresh title match written to disk and the database
     * before it is returned. A blank title, an empty search, a fetch failure
     * and a disk-write failure all leave the card's placeholder in place.
     */
    public Option<String> resolve(String key, String title) {
        Option<MoviePoster> stored = posters.byKey(userId, key)
                .getOrElse(Option.none());
        if (stored.isDefined()) {
            MoviePoster reference = stored.get();
            Option<String> fromDisk = readPoster(key, reference.mime());
            if (fromDisk.isDefined()) {
                return fromDisk;
            }
            return fetchAndStore(key, reference.tmdbId(), reference.url());
        }
        if (misses.contains(key)) {
            return Option.none();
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
        return fetchAndStore(key, match.get().id(), match.get().posterUrl());
    }

    private Option<String> fetchAndStore(String key, int tmdbId, String posterUrl) {
        return tmdb.posterDataUri(posterUrl)
                .flatMap(uri -> PosterCodec.decode(uri)
                        .filter(poster -> poster.bytes().length > 0
                                && poster.bytes().length <= MAX_POSTER_BYTES)
                        .flatMap(poster -> {
                            if (!storeFile(key, poster)) {
                                return Option.none();
                            }
                            posters.write(userId, key, tmdbId, posterUrl,
                                    poster.mime(), Instant.now().getEpochSecond());
                            return Option.some(uri);
                        }));
    }

    /** Reads one saved poster file back into the data-URI shape the page drains. */
    private Option<String> readPoster(String key, String mime) {
        return Try.of(() -> Files.readAllBytes(pathFor(key, mime)))
                .toOption()
                .filter(bytes -> bytes.length > 0 && bytes.length <= MAX_POSTER_BYTES)
                .map(bytes -> PosterCodec.dataUri(new Poster(bytes, mime)));
    }

    private boolean storeFile(String key, Poster poster) {
        Path temp = null;
        try {
            Files.createDirectories(directory);
            temp = Files.createTempFile(directory, "poster.", ".tmp");
            Files.write(temp, poster.bytes());
            move(temp, pathFor(key, poster.mime()));
            return true;
        } catch (Exception error) {
            return false;
        } finally {
            if (temp != null) {
                try {
                    Files.deleteIfExists(temp);
                } catch (Exception ignored) {
                    // Best-effort cleanup of a temporary file.
                }
            }
        }
    }

    private Path pathFor(String key, String mime) {
        return directory.resolve(hash(userId + "\n" + key) + extension(mime));
    }

    private static String hash(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                hex.append(Character.forDigit((b >> 4) & 0xf, 16))
                        .append(Character.forDigit(b & 0xf, 16));
            }
            return hex.toString();
        } catch (Exception unavailable) {
            throw new IllegalStateException("SHA-256 unavailable", unavailable);
        }
    }

    private static String extension(String mime) {
        String normalized = mime == null ? "" : mime.trim().toLowerCase(Locale.ROOT);
        return switch (normalized) {
            case "image/jpeg", "image/jpg" -> ".jpg";
            case "image/png" -> ".png";
            case "image/webp" -> ".webp";
            case "image/gif" -> ".gif";
            default -> ".img";
        };
    }

    private static void move(Path from, Path to) throws java.io.IOException {
        try {
            Files.move(from, to, StandardCopyOption.REPLACE_EXISTING,
                    StandardCopyOption.ATOMIC_MOVE);
        } catch (AtomicMoveNotSupportedException e) {
            Files.move(from, to, StandardCopyOption.REPLACE_EXISTING);
        }
    }
}
