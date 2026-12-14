package vangogh.storage;

import io.vavr.control.Option;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.storage.model.Poster;

import java.nio.charset.StandardCharsets;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;

/**
 * The My Movies poster cache: one image per row key, replaced on a re-resolve,
 * and dropped with the row it decorates.
 */
class LocalMoviePosterRepositoryTest {

    private static final String KEY = "folder:C:/Films/Metropolis";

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
    void aWrittenPosterReadsBackWithItsBytesAndMime() {
        byte[] bytes = "jpeg-bytes".getBytes(StandardCharsets.UTF_8);

        assertTrue(posters.write(userId, KEY, 19, bytes, "image/jpeg", 1000L).get());

        Option<Poster> stored = posters.byKey(userId, KEY).get();
        assertTrue(stored.isDefined());
        assertArrayEquals(bytes, stored.get().bytes());
        assertEquals("image/jpeg", stored.get().mime());
    }

    @Test
    void aKeyWithoutAPosterAnswersNone() {
        assertTrue(posters.byKey(userId, KEY).get().isEmpty());
    }

    @Test
    void writingTheSameKeyReplacesTheOldImage() {
        posters.write(userId, KEY, 19, "old".getBytes(StandardCharsets.UTF_8),
                "image/jpeg", 1000L);

        assertTrue(posters.write(userId, KEY, 77, "new".getBytes(StandardCharsets.UTF_8),
                "image/png", 2000L).get());

        Option<Poster> stored = posters.byKey(userId, KEY).get();
        assertArrayEquals("new".getBytes(StandardCharsets.UTF_8), stored.get().bytes());
        assertEquals("image/png", stored.get().mime());

        int rows = database.read(context -> context
                .fetchOne("select count(*) from local_movie_poster where movie_key = ?", KEY)
                .get(0, Integer.class));
        assertEquals(1, rows, "the upsert keeps one row per key");
    }

    @Test
    void droppingTheRowCascadesItsPoster() {
        posters.write(userId, KEY, 19, "bytes".getBytes(StandardCharsets.UTF_8),
                "image/jpeg", 1000L);

        assertEquals(1, new LocalMovieRepository(database).remove(userId, KEY).get());

        assertTrue(posters.byKey(userId, KEY).get().isEmpty(),
                "the foreign key drops the cached image with its row");
    }
}
