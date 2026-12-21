package vangogh.localmovies;

import io.vavr.control.Option;
import io.vavr.control.Try;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.net.ApiResponse;
import vangogh.net.TmdbClient;
import vangogh.movie.TmdbMovieService;
import vangogh.storage.Database;
import vangogh.storage.LocalMoviePosterRepository;
import vangogh.storage.LocalMovieRepository;
import vangogh.storage.UserRepository;
import vangogh.storage.model.LocalMovie;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * My Movies' poster cache: the URL lives in {@code local_movie_poster}, the
 * image bytes live under {@code ~/.van-gogh/my-movie-posters}.
 */
class LocalMoviePostersTest {

    private static final String KEY = "folder:C:/Films/Cached";
    private static final String TITLE = "Cached";
    private static final String DATA_URI = "data:image/jpeg;base64,cG9zdGVy";
    private static final String POSTER_URL = "https://image.tmdb.org/t/p/w500/poster.jpg";

    @TempDir
    Path temp;

    private Database database;
    private Path posterDir;
    private long userId;
    private AtomicInteger searches;
    private AtomicInteger fetches;

    @BeforeEach
    void setUp() {
        database = Database.open(temp.resolve("posters.db"));
        posterDir = temp.resolve("my-movie-posters");
        userId = new UserRepository(database).local().get().id();
        new LocalMovieRepository(database)
                .add(userId, KEY, TITLE, "C:/Films/Cached", "C:/Films/Cached/film.mkv",
                        LocalMovie.MOVIE, 0L)
                .getOrElseThrow(error -> new AssertionError("seed failed: " + error));
        searches = new AtomicInteger();
        fetches = new AtomicInteger();
    }

    @AfterEach
    void tearDown() {
        database.close();
    }

    private TmdbMovieService tmdb() {
        return new TmdbMovieService(new TmdbClient("test-key") {
            @Override
            public Try<ApiResponse> searchMulti(String query) {
                searches.incrementAndGet();
                return Try.success(new ApiResponse(200, """
                    {"page":1,"results":[
                      {"id":42,"media_type":"movie","title":"Cached","poster_path":"/poster.jpg"}
                    ]}
                    """, null));
            }

            @Override
            public Option<String> loadPosterDataUri(String posterUrl) {
                fetches.incrementAndGet();
                return Option.some(DATA_URI);
            }
        });
    }

    @Test
    void aResolvedPosterStoresTheUrlAndSavesTheImageToThePosterFolder() throws Exception {
        LocalMoviePosters posters = new LocalMoviePosters(database, tmdb(), posterDir);

        assertEquals(DATA_URI, posters.resolve(KEY, TITLE).get());

        var stored = new LocalMoviePosterRepository(database).byKey(userId, KEY).get();
        assertTrue(stored.isDefined());
        assertEquals(42, stored.get().tmdbId());
        assertEquals(POSTER_URL, stored.get().url());
        assertEquals("image/jpeg", stored.get().mime());
        assertEquals(1, searches.get());
        assertEquals(1, fetches.get());
        try (var files = Files.list(posterDir)) {
            assertEquals(1, files.count(), "the poster image is saved as a file");
        }
        assertFalse(Files.exists(posterDir.resolve("poster.jpg")),
                "the file name is derived from the row key, not the URL");
    }

    @Test
    void aSavedPosterReadsBackWithoutTouchingTheNetwork() {
        new LocalMoviePosters(database, tmdb(), posterDir).resolve(KEY, TITLE);

        searches.set(0);
        fetches.set(0);
        LocalMoviePosters reopened = new LocalMoviePosters(database, tmdb(), posterDir);

        assertEquals(DATA_URI, reopened.resolve(KEY, TITLE).get());
        assertEquals(0, searches.get(), "the shelf does not search TMDB again");
        assertEquals(0, fetches.get(), "the image comes from the saved file");
    }

    @Test
    void aMissingPosterFileIsRefetchedFromTheStoredUrl() throws Exception {
        new LocalMoviePosters(database, tmdb(), posterDir).resolve(KEY, TITLE);
        try (var files = Files.list(posterDir)) {
            for (Path file : files.toList()) {
                Files.delete(file);
            }
        }
        searches.set(0);
        fetches.set(0);

        Option<String> resolved = new LocalMoviePosters(database, tmdb(), posterDir)
                .resolve(KEY, TITLE);

        assertEquals(DATA_URI, resolved.get());
        assertEquals(0, searches.get(), "the stored URL replaces a new title search");
        assertEquals(1, fetches.get(), "the image is fetched again");
        try (var files = Files.list(posterDir)) {
            assertEquals(1, files.count(), "the image file is recreated");
        }
    }
}
