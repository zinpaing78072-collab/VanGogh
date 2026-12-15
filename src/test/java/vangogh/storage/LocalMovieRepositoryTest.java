package vangogh.storage;

import io.vavr.collection.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.storage.model.LocalMovie;

import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;

/**
 * The local_movie index: idempotent adds, the partial unique file index, the
 * watch state derivation, and removal.
 */
class LocalMovieRepositoryTest {

    @TempDir
    Path temp;

    private Database database;
    private LocalMovieRepository movies;
    private long userId;

    @BeforeEach
    void setUp() {
        database = Database.open(temp.resolve("movies.db"));
        movies = new LocalMovieRepository(database);
        userId = new UserRepository(database).local().get().id();
    }

    @AfterEach
    void tearDown() {
        database.close();
    }

    @Test
    void addingTheSameKeyKeepsTheFirstRow() {
        movies.add(userId, "file:/films/a.mp4", "A Film", null, "/films/a.mp4", 100);

        movies.add(userId, "file:/films/a.mp4", "Another Title", null, "/films/a.mp4", 200);

        List<LocalMovie> rows = movies.list(userId).get();
        assertEquals(1, rows.size());
        assertEquals("A Film", rows.get(0).title());
        assertEquals(100, rows.get(0).addedAt());
    }

    @Test
    void linkingWritesTheFolderAndTheChosenFile() {
        movies.add(userId, "folder:/films/ran", "Ran", "/films/ran", "/films/ran/a.mkv", 100);

        assertEquals(1, movies.link(userId, "folder:/films/ran",
                "/films/ran", "/films/ran/b.mkv").get());

        LocalMovie row = movies.find(userId, "folder:/films/ran").get().get();
        assertEquals("/films/ran", row.folder());
        assertEquals("/films/ran/b.mkv", row.file());
        assertEquals("Ran", row.title(), "linking keeps the row's title");
    }

    @Test
    void progressIsStoredAsSecondsAndADerivedFraction() {
        movies.add(userId, "file:/films/a.mp4", "A Film", null, "/films/a.mp4", 100);

        assertEquals(1, movies.saveProgress(userId, "file:/films/a.mp4", 600, 1200, 500).get());

        LocalMovie row = movies.list(userId).get().get(0);
        assertEquals(600, row.positionSeconds());
        assertEquals(1200, row.durationSeconds());
        assertEquals(0.5, row.progress(), 1e-6);
        assertEquals(500, row.lastWatchedAt());
    }

    @Test
    void aZeroDurationWritesNoProgress() {
        movies.add(userId, "file:/films/a.mp4", "A Film", null, "/films/a.mp4", 100);

        movies.saveProgress(userId, "file:/films/a.mp4", 30, 0, 500);

        LocalMovie row = movies.list(userId).get().get(0);
        assertEquals(0, row.positionSeconds());
        assertEquals(0.0, row.progress(), 1e-6);
    }

    @Test
    void thePartialIndexRejectsASecondOwnerOfOneVideo() {
        assertTrue(movies.add(userId, "file:/films/a.mp4", "A Film",
                null, "/films/a.mp4", 100).isRight());

        assertTrue(movies.add(userId, "folder:/films", "Films",
                "/films", "/films/a.mp4", 200).isLeft(),
                "a video can only belong to one row");
    }

    @Test
    void twoRowsMayShareAFolderButNotAFile() {
        assertTrue(movies.add(userId, "folder:/films/one", "One",
                "/films/one", "/films/one/a.mp4", 100).isRight());
        assertTrue(movies.add(userId, "folder:/films/two", "Two",
                "/films/one", "/films/one/b.mp4", 200).isRight(),
                "folders are not unique");

        assertEquals(2, movies.list(userId).get().size());
    }

    @Test
    void removeDropsOneRowAndClearDropsTheRest() {
        movies.add(userId, "file:/films/a.mp4", "A", null, "/films/a.mp4", 100);
        movies.add(userId, "file:/films/b.mp4", "B", null, "/films/b.mp4", 200);

        assertEquals(1, movies.remove(userId, "file:/films/a.mp4").get());
        assertEquals(List.of("B"), movies.list(userId).get().map(LocalMovie::title));

        assertEquals(1, movies.clear(userId).get());
        assertEquals(List.of(), movies.list(userId).get());
    }

    @Test
    void rowsAreScopedToTheUser() {
        movies.add(userId, "file:/films/a.mp4", "A", null, "/films/a.mp4", 100);

        assertEquals(List.of(), movies.list(userId + 1).get());
    }
}
