package vangogh.library;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/**
 * The SQLite store behind My Lists. The sample seed is off here, so each test
 * sees exactly the rows it writes; a second test seeds once and proves the
 * sample library lands only on an empty database.
 */
class LibraryStoreTest {

    @TempDir
    Path temp;

    private LibraryStore store() {
        return new LibraryStore(temp.resolve("library.db"), false);
    }

    private static LibraryItem movie(String id, String title, boolean watchlist, boolean favorite) {
        return movieAt(id, title, "2026-11-22T20:00:00Z", watchlist, favorite);
    }

    private static LibraryItem movieAt(String id, String title, String savedAt,
                                       boolean watchlist, boolean favorite) {
        return new LibraryItem(id, "movie", title, "Christopher Nolan", 2010,
                "Science Fiction · 2h 28m", "8.4",
                "https://image.tmdb.org/t/p/w500/poster.jpg", "A dream heist.",
                watchlist, favorite, LibraryItem.WANT, 0, "", savedAt);
    }

    @Test
    void aFreshStoreIsEmpty() {
        LibraryStore store = store();

        assertTrue(store.isEmpty());
        assertEquals(List.of(), store.loadAll());
    }

    @Test
    void saveThenLoadRoundTripsEveryField() {
        LibraryStore store = store();

        store.save(movie("27205", "Inception", true, true));

        List<LibraryItem> items = store.loadAll();
        assertEquals(1, items.size());
        LibraryItem item = items.get(0);
        assertEquals("27205", item.id());
        assertEquals("movie", item.form());
        assertEquals("Inception", item.title());
        assertEquals("Christopher Nolan", item.creator());
        assertEquals(2010, item.year());
        assertEquals("Science Fiction · 2h 28m", item.meta());
        assertEquals("8.4", item.rating());
        assertEquals("https://image.tmdb.org/t/p/w500/poster.jpg", item.artUrl());
        assertEquals("A dream heist.", item.overview());
        assertTrue(item.watchlist());
        assertTrue(item.favorite());
        assertEquals(LibraryItem.WANT, item.status());
        assertEquals("2026-11-22T20:00:00Z", item.savedAt());
        assertEquals("movie:27205", item.key());
    }

    @Test
    void savingTheSameKeyTwiceUpdatesInsteadOfDuplicating() {
        LibraryStore store = store();
        store.save(movie("27205", "Inception", true, false));

        LibraryItem updated = new LibraryItem("27205", "movie", "Inception",
                "Christopher Nolan", 2010, "Science Fiction · 2h 28m", "8.4",
                "https://image.tmdb.org/t/p/w500/poster.jpg", "A dream heist.",
                false, true, LibraryItem.DONE, 100, "Watched it twice.", "2026-11-23T20:00:00Z");
        store.save(updated);

        List<LibraryItem> items = store.loadAll();
        assertEquals(1, items.size());
        assertFalse(items.get(0).watchlist());
        assertTrue(items.get(0).favorite());
        assertEquals(LibraryItem.DONE, items.get(0).status());
        assertEquals(100, items.get(0).progress());
        assertEquals("Watched it twice.", items.get(0).note());
    }

    @Test
    void theSameSourceIdCanLiveInTwoForms() {
        LibraryStore store = store();
        store.save(movie("Dune", "Dune", true, false));
        store.save(new LibraryItem("Dune", "book", "Dune", "Frank Herbert", 1965,
                "592 pages", "4.2", "https://covers.openlibrary.org/b/id/1-L.jpg", "",
                false, true, LibraryItem.WANT, 0, "", "2026-11-20T18:00:00Z"));

        List<LibraryItem> items = store.loadAll();
        assertEquals(2, items.size());
        assertEquals(java.util.Set.of("movie:Dune", "book:Dune"),
                items.stream().map(LibraryItem::key).collect(java.util.stream.Collectors.toSet()));
    }

    @Test
    void loadIsNewestSaveFirst() {
        LibraryStore store = store();
        store.save(movieAt("1", "Oldest", "2026-01-01T00:00:00Z", true, false));
        store.save(movieAt("2", "Newest", "2026-11-01T00:00:00Z", true, false));

        assertEquals(List.of("Newest", "Oldest"),
                store.loadAll().stream().map(LibraryItem::title).toList());
    }

    @Test
    void removeDropsTheRowAndItsListMembership() {
        LibraryStore store = store();
        store.save(movie("27205", "Inception", true, true));

        store.remove("movie:27205");

        assertTrue(store.isEmpty());
        assertEquals(List.of(), store.loadAll());
    }

    @Test
    void removeOfAMissingKeyIsANoOp() {
        LibraryStore store = store();

        store.remove("movie:nope");

        assertTrue(store.isEmpty());
    }

    @Test
    void theSampleLibrarySeedsAnEmptyDatabaseOnce() {
        Path db = temp.resolve("seeded.db");
        LibraryStore first = new LibraryStore(db, true);

        List<LibraryItem> seeded = first.loadAll();
        assertFalse(seeded.isEmpty());
        assertTrue(seeded.stream().anyMatch(item -> item.form().equals("movie")));
        assertTrue(seeded.stream().anyMatch(item -> item.form().equals("music")));
        assertTrue(seeded.stream().anyMatch(item -> item.form().equals("book")));
        assertTrue(seeded.stream().anyMatch(item -> item.form().equals("game")));
        assertTrue(seeded.stream().allMatch(item -> !item.artUrl().isBlank()));

        first.remove("movie:27205");
        int afterRemoval = first.loadAll().size();

        // A second open must not re-seed (the user removed a row on purpose).
        LibraryStore second = new LibraryStore(db, true);
        assertEquals(afterRemoval, second.loadAll().size());
        assertFalse(second.loadAll().stream().anyMatch(item -> item.id().equals("27205")));
    }

    @Test
    void statusCyclesWantProgressDone() {
        LibraryItem want = movie("1", "One", true, false);
        assertEquals(LibraryItem.PROGRESS, want.nextStatus());

        LibraryItem progress = new LibraryItem("1", "movie", "One", "", 2010, "", "",
                "", "", true, false, LibraryItem.PROGRESS, 40, "", "");
        assertEquals(LibraryItem.DONE, progress.nextStatus());

        LibraryItem done = new LibraryItem("1", "movie", "One", "", 2010, "", "",
                "", "", true, false, LibraryItem.DONE, 100, "", "");
        assertEquals(LibraryItem.WANT, done.nextStatus());
    }

    @Test
    void anUnknownFormOrStatusFallsBackToSafeDefaults() {
        LibraryItem item = new LibraryItem("1", "podcast", "  ", null, -3, null, null,
                null, null, false, false, "paused", 240, null, null);

        assertEquals("movie", item.form());
        assertEquals("Untitled", item.title());
        assertEquals("", item.creator());
        assertEquals(LibraryItem.WANT, item.status());
        assertEquals(100, item.progress());
        assertEquals("", item.savedAt());
    }
}
