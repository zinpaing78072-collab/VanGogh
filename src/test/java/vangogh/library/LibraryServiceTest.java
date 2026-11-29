package vangogh.library;

import io.vavr.control.Either;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/**
 * My Lists over the storage layer. The sample seed is off here, so each test
 * sees exactly the rows it writes; the last test seeds once and proves the
 * sample library lands only on an empty queue.
 */
class LibraryServiceTest {

    @TempDir
    Path temp;

    private LibraryService library() {
        return new LibraryService(temp.resolve("library.db"), false);
    }

    private static <T> T ok(Either<?, T> result) {
        assertTrue(result.isRight(), () -> "expected a right, got " + result);
        return result.get();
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
    void aFreshLibraryIsEmpty() {
        LibraryService library = library();

        assertTrue(library.isEmpty());
        assertEquals(List.of(), ok(library.load()));
    }

    @Test
    void saveThenLoadRoundTripsTheCardAndTheRow() {
        LibraryService library = library();

        ok(library.save(movie("27205", "Inception", true, true)));

        List<LibraryItem> items = ok(library.load());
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
        LibraryService library = library();
        ok(library.save(movie("27205", "Inception", true, false)));

        LibraryItem updated = new LibraryItem("27205", "movie", "Inception",
                "Christopher Nolan", 2010, "Science Fiction · 2h 28m", "8.4",
                "https://image.tmdb.org/t/p/w500/poster.jpg", "A dream heist.",
                true, true, LibraryItem.DONE, 100, "Watched it twice.", "2026-11-23T20:00:00Z");
        ok(library.save(updated));

        List<LibraryItem> items = ok(library.load());
        assertEquals(1, items.size());
        assertTrue(items.get(0).watchlist());
        assertTrue(items.get(0).favorite());
        assertEquals(LibraryItem.DONE, items.get(0).status());
        assertEquals(100, items.get(0).progress());
        assertEquals("Watched it twice.", items.get(0).note());
    }

    @Test
    void aToggleOnAnOlderRowNeverTouchesTheNewestInsert() {
        LibraryService library = library();
        ok(library.save(movie("1", "First", true, false)));
        ok(library.save(movie("2", "Second", true, false)));

        // Re-saving the older row is an ON CONFLICT update, which must resolve
        // back to that row's own id — not to whatever was inserted last.
        ok(library.save(movie("1", "First", true, true)));

        List<LibraryItem> items = ok(library.load());
        LibraryItem first = items.stream().filter(row -> row.id().equals("1")).findFirst().orElseThrow();
        LibraryItem second = items.stream().filter(row -> row.id().equals("2")).findFirst().orElseThrow();
        assertTrue(first.favorite());
        assertFalse(second.favorite());
    }

    @Test
    void theSameSourceIdCanLiveInTwoForms() {
        LibraryService library = library();
        ok(library.save(movie("Dune", "Dune", true, false)));
        ok(library.save(new LibraryItem("Dune", "book", "Dune", "Frank Herbert", 1965,
                "592 pages", "4.2", "https://covers.openlibrary.org/b/id/1-L.jpg", "",
                true, true, LibraryItem.WANT, 0, "", "2026-11-20T18:00:00Z")));

        List<LibraryItem> items = ok(library.load());
        assertEquals(2, items.size());
        assertEquals(java.util.Set.of("movie:Dune", "book:Dune"),
                items.stream().map(LibraryItem::key).collect(java.util.stream.Collectors.toSet()));
    }

    @Test
    void loadIsNewestSaveFirst() {
        LibraryService library = library();
        ok(library.save(movieAt("1", "Oldest", "2026-01-01T00:00:00Z", true, false)));
        ok(library.save(movieAt("2", "Newest", "2026-11-01T00:00:00Z", true, false)));

        assertEquals(List.of("Newest", "Oldest"),
                ok(library.load()).stream().map(LibraryItem::title).toList());
    }

    @Test
    void aToggleKeepsTheOriginalSaveDateSoTheQueueDoesNotReorder() {
        LibraryService library = library();
        ok(library.save(movieAt("1", "First", "2026-01-01T00:00:00Z", true, false)));
        ok(library.save(movieAt("2", "Second", "2026-06-01T00:00:00Z", true, false)));

        ok(library.save(movieAt("1", "First", "2026-11-01T00:00:00Z", true, true)));

        assertEquals(List.of("Second", "First"),
                ok(library.load()).stream().map(LibraryItem::title).toList());
    }

    @Test
    void removeDropsTheQueueRow() {
        LibraryService library = library();
        ok(library.save(movie("27205", "Inception", true, true)));

        ok(library.remove("movie:27205"));

        assertTrue(library.isEmpty());
        assertEquals(List.of(), ok(library.load()));
    }

    @Test
    void removeOfAMissingKeyIsANoOp() {
        LibraryService library = library();

        ok(library.remove("movie:nope"));

        assertTrue(library.isEmpty());
    }

    @Test
    void removeWithoutAKeyIsRefused() {
        LibraryService library = library();

        assertTrue(library.remove(" ").isLeft());
        assertTrue(library.remove(null).isLeft());
    }

    @Test
    void saveWithoutAnIdIsRefused() {
        LibraryService library = library();

        assertTrue(library.save(movie("  ", "Nameless", true, false)).isLeft());
        assertTrue(library.load().isRight());
        assertTrue(library.isEmpty());
    }

    @Test
    void theSampleLibrarySeedsAnEmptyQueueOnce() {
        Path db = temp.resolve("seeded.db");
        LibraryService first = new LibraryService(db, true);

        List<LibraryItem> seeded = ok(first.load());
        assertFalse(seeded.isEmpty());
        assertTrue(seeded.stream().anyMatch(item -> item.form().equals("movie")));
        assertTrue(seeded.stream().anyMatch(item -> item.form().equals("music")));
        assertTrue(seeded.stream().anyMatch(item -> item.form().equals("book")));
        assertTrue(seeded.stream().anyMatch(item -> item.form().equals("game")));
        assertTrue(seeded.stream().allMatch(item -> !item.artUrl().isBlank()));

        ok(first.remove("movie:27205"));
        int afterRemoval = ok(first.load()).size();

        // A second open must not re-seed (the user removed a row on purpose).
        LibraryService second = new LibraryService(db, true);
        assertEquals(afterRemoval, ok(second.load()).size());
        assertFalse(ok(second.load()).stream().anyMatch(item -> item.id().equals("27205")));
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
