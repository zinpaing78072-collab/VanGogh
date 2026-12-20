package vangogh.library;

import io.vavr.control.Either;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.storage.model.Poster;

import java.nio.file.Path;
import java.util.ArrayList;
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

    private final List<LibraryService> opened = new ArrayList<>();

    /** Close SQLite handles before JUnit removes the temp directory on Windows. */
    @AfterEach
    void closeLibraries() {
        opened.forEach(LibraryService::close);
        opened.clear();
    }

    private LibraryService open(Path db, boolean seed) {
        LibraryService library = new LibraryService(db, seed);
        opened.add(library);
        return library;
    }

    private LibraryService library() {
        return open(temp.resolve("library.db"), false);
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

    // ---------------------------------------------------------------- posters

    @Test
    void aFetchedPosterIsCachedAndServedBack() {
        LibraryService library = library();
        ok(library.save(movie("27205", "Inception", true, true)));
        byte[] bytes = {1, 2, 3, 4};

        assertTrue(ok(library.cachePoster("movie", "27205", bytes, "image/jpeg")));

        Poster poster = ok(library.poster("movie", "27205")).get();
        assertArrayEquals(bytes, poster.bytes());
        assertEquals("image/jpeg", poster.mime());
    }

    @Test
    void aPosterForAnUnknownItemIsNotCached() {
        LibraryService library = library();

        assertFalse(ok(library.cachePoster("movie", "nope", new byte[]{1}, "image/jpeg")));
        assertTrue(ok(library.poster("movie", "nope")).isEmpty());
    }

    @Test
    void anEmptyOrOversizePosterIsNotCached() {
        LibraryService library = library();
        ok(library.save(movie("27205", "Inception", true, true)));

        assertFalse(ok(library.cachePoster("movie", "27205", new byte[0], "image/jpeg")));
        assertFalse(ok(library.cachePoster("movie", "27205",
                new byte[512 * 1024 + 1], "image/jpeg")));
        assertTrue(ok(library.poster("movie", "27205")).isEmpty());
    }

    @Test
    void removingAnItemClearsItsCachedPoster() {
        LibraryService library = library();
        ok(library.save(movie("27205", "Inception", true, true)));
        ok(library.cachePoster("movie", "27205", new byte[]{1, 2}, "image/jpeg"));

        ok(library.remove("movie:27205"));

        assertTrue(ok(library.poster("movie", "27205")).isEmpty());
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
        LibraryService first = open(db, true);

        List<LibraryItem> seeded = ok(first.load());
        assertFalse(seeded.isEmpty());
        assertTrue(seeded.stream().anyMatch(item -> item.form().equals("movie")));
        assertTrue(seeded.stream().anyMatch(item -> item.form().equals("music")));
        assertTrue(seeded.stream().anyMatch(item -> item.form().equals("book")));
        assertTrue(seeded.stream().anyMatch(item -> item.form().equals("game")));
        // Every form keeps at least one art-bearing row for the artwork stream;
        // the rest are Home seeds and ship without a network URL.
        for (String form : List.of("movie", "music", "book", "game")) {
            assertTrue(seeded.stream().anyMatch(item ->
                    item.form().equals(form) && !item.artUrl().isBlank()), form);
        }

        ok(first.remove("movie:27205"));
        int afterRemoval = ok(first.load()).size();

        // A second open must not re-seed (the user removed a row on purpose).
        LibraryService second = open(db, true);
        assertEquals(afterRemoval, ok(second.load()).size());
        assertFalse(ok(second.load()).stream().anyMatch(item -> item.id().equals("27205")));
    }

    @Test
    void theSampleLibrarySeedsItsBundledPosters() {
        LibraryService library = open(temp.resolve("seeded-posters.db"), true);

        for (LibraryItem item : ok(library.load())) {
            if (!item.artUrl().isBlank()) {
                assertTrue(ok(library.poster(item.form(), item.id())).isDefined(), item.key());
            }
        }

        // A row without bundled art stays on the artwork stream.
        assertTrue(ok(library.poster("movie", "603")).isEmpty());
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

    // ------------------------------------------------------------ collections

    private static final long NOW = 1_700_000_000L;

    private CollectionDraft shelf(String name) {
        return new CollectionDraft("", name, "pink", "");
    }

    @Test
    void aCollectionFilesASavedItemAndTheItemCarriesTheShelfIds() {
        LibraryService library = library();
        ok(library.save(movie("1", "Heat", true, true)));
        long shelfId = ok(library.saveCollection(shelf("Neon Noir"), NOW));

        ok(library.setCollectionMember(shelfId, "movie:1", true, NOW));

        LibrarySnapshot page = ok(library.snapshot());
        LibraryItem item = page.items().get(0);
        assertTrue(item.savedId() > 0);
        assertEquals(java.util.List.of(item.savedId()), page.collections().get(0).memberIds());
        assertEquals(java.util.List.of(shelfId), item.collectionIds());
    }

    @Test
    void oneSavedItemCanHangInSeveralShelves() {
        LibraryService library = library();
        ok(library.save(movie("1", "Heat", true, true)));
        long noir = ok(library.saveCollection(shelf("Neon Noir"), NOW));
        long haul = ok(library.saveCollection(new CollectionDraft("", "Long Haul", "lime", ""), NOW));

        ok(library.setCollectionMember(noir, "movie:1", true, NOW));
        ok(library.setCollectionMember(haul, "movie:1", true, NOW));

        assertEquals(java.util.List.of(noir, haul), ok(library.load()).get(0).collectionIds());
    }

    @Test
    void clearingTheStarKeepsTheItemInItsCollections() {
        LibraryService library = library();
        ok(library.save(movie("1", "Heat", true, true)));
        long noir = ok(library.saveCollection(shelf("Neon Noir"), NOW));
        ok(library.setCollectionMember(noir, "movie:1", true, NOW));

        // The star is an independent flag; unfiling is its own action.
        ok(library.save(movie("1", "Heat", true, false)));

        assertEquals(java.util.List.of(noir), ok(library.load()).get(0).collectionIds());
        assertEquals(java.util.List.of(noir),
                ok(library.snapshot()).collections().get(0).memberIds());
    }

    @Test
    void aSavedItemJoinsACollectionWithoutBeingStarred() {
        LibraryService library = library();
        ok(library.save(movie("1", "Heat", true, false)));
        long noir = ok(library.saveCollection(shelf("Neon Noir"), NOW));

        ok(library.setCollectionMember(noir, "movie:1", true, NOW));

        LibraryItem item = ok(library.load()).get(0);
        assertFalse(item.favorite());
        assertEquals(java.util.List.of(noir), item.collectionIds());
    }

    @Test
    void anItemThatIsNotSavedCannotJoinACollection() {
        LibraryService library = library();
        long noir = ok(library.saveCollection(shelf("Neon Noir"), NOW));

        assertTrue(library.setCollectionMember(noir, "movie:1", true, NOW).isLeft());
    }

    @Test
    void deletingACollectionUnfilesItsItemsWithoutUnsavingThem() {
        LibraryService library = library();
        ok(library.save(movie("1", "Heat", true, true)));
        long noir = ok(library.saveCollection(shelf("Neon Noir"), NOW));
        ok(library.setCollectionMember(noir, "movie:1", true, NOW));

        ok(library.deleteCollection(noir));

        LibrarySnapshot page = ok(library.snapshot());
        assertEquals(1, page.items().size());
        assertEquals(java.util.List.of(), page.items().get(0).collectionIds());
        assertTrue(page.collections().isEmpty());
    }

    @Test
    void renamingACollectionKeepsItsMembership() {
        LibraryService library = library();
        ok(library.save(movie("1", "Heat", true, true)));
        long noir = ok(library.saveCollection(shelf("Neon Noir"), NOW));
        ok(library.setCollectionMember(noir, "movie:1", true, NOW));

        ok(library.saveCollection(new CollectionDraft(String.valueOf(noir), "Chrome", "cyan",
                "Rain."), NOW));

        LibrarySnapshot page = ok(library.snapshot());
        assertEquals("Chrome", page.collections().get(0).name());
        assertEquals(java.util.List.of(noir), page.items().get(0).collectionIds());
    }

    @Test
    void theSampleShelvesSeedOnceWithMembers() {
        Path db = temp.resolve("shelved.db");
        LibraryService first = open(db, true);

        LibrarySnapshot page = ok(first.snapshot());
        assertEquals(4, page.collections().size());
        assertTrue(page.collections().stream().allMatch(c -> !c.memberIds().isEmpty()));
        assertTrue(page.items().stream().anyMatch(item -> !item.collectionIds().isEmpty()));

        // A second open never resurrects a removed membership.
        long noir = page.collections().get(0).id();
        ok(first.setCollectionMember(noir, "movie:27205", false, NOW));
        LibraryService second = open(db, true);
        LibraryItem inception = ok(second.snapshot()).items().stream()
                .filter(item -> item.id().equals("27205"))
                .findFirst()
                .orElseThrow();
        assertFalse(inception.collectionIds().contains(noir));
    }
}
