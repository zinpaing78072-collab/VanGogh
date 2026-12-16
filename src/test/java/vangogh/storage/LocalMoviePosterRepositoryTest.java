package vangogh.storage;

import io.vavr.control.Option;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.storage.model.MoviePoster;

import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;

/**
 * The My Movies poster cache: one URL per row key, replaced on a re-resolve,
 * and dropped with the row it decorates.
 */
class LocalMoviePosterRepositoryTest {

    private static final String KEY = "folder:C:/Films/Metropolis";
    private static final String URL = "https://image.tmdb.org/t/p/w500/poster.jpg";

    @TempDir
    Path temp;

    private Database database;
    private LocalMoviePosterRepository posters;
    private long userId;

    @BeforeEach
    void setUp() {
        database = Database.open(temp.resolve("posters.db"));
        posters = new LocalMoviePosterRepository(database);
        userId = new UserRepository(database).local().get().id();
        new LocalMovieRepository(database)
                .add(userId, KEY, "Metropolis", "C:/Films/Metropolis",
                        "C:/Films/Metropolis/metropolis.mkv", 0L)
                .getOrElseThrow(error -> new AssertionError("could not seed the row: " + error));
    }

    @AfterEach
    void tearDown() {
        database.close();
    }

    @Test
    void aWrittenPosterReadsBackWithItsUrlAndMime() {
        assertTrue(posters.write(userId, KEY, 19, URL, "image/jpeg", 1000L).get());

        Option<MoviePoster> stored = posters.byKey(userId, KEY).get();
        assertTrue(stored.isDefined());
        assertEquals(19, stored.get().tmdbId());
        assertEquals(URL, stored.get().url());
        assertEquals("image/jpeg", stored.get().mime());
    }

    @Test
    void aKeyWithoutAPosterAnswersNone() {
        assertTrue(posters.byKey(userId, KEY).get().isEmpty());
    }

    @Test
    void writingTheSameKeyReplacesTheOldReference() {
        posters.write(userId, KEY, 19, URL, "image/jpeg", 1000L);

        String replacement = "https://image.tmdb.org/t/p/w500/new.png";
        assertTrue(posters.write(userId, KEY, 77, replacement, "image/png", 2000L).get());

        Option<MoviePoster> stored = posters.byKey(userId, KEY).get();
        assertEquals(77, stored.get().tmdbId());
        assertEquals(replacement, stored.get().url());
        assertEquals("image/png", stored.get().mime());

        int rows = database.read(context -> context
                .fetchOne("select count(*) from local_movie_poster where movie_key = ?", KEY)
                .get(0, Integer.class));
        assertEquals(1, rows, "the upsert keeps one row per key");
    }

    @Test
    void droppingTheRowCascadesItsPoster() {
        posters.write(userId, KEY, 19, URL, "image/jpeg", 1000L);

        assertEquals(1, new LocalMovieRepository(database).remove(userId, KEY).get());

        assertTrue(posters.byKey(userId, KEY).get().isEmpty(),
                "the foreign key drops the cached poster with its row");
    }
}
