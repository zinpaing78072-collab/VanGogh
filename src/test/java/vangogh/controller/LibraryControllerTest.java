package vangogh.controller;

import build.krema.core.event.EventEmitter;
import build.krema.core.event.KremaEvent;
import io.vavr.control.Option;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.library.CollectionDraft;
import vangogh.library.LibraryArtFetcher;
import vangogh.library.LibraryItem;
import vangogh.library.LibraryReply;
import vangogh.library.LibraryService;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * My Lists IPC. Every command is synchronous; only artwork is asynchronous, so
 * these tests drive the drain the way the page does — poll until it answers −1.
 */
class LibraryControllerTest {

    @TempDir
    Path temp;

    private final List<ExecutorService> pools = new ArrayList<>();
    private final List<LibraryService> services = new ArrayList<>();

    private ExecutorService pool() {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        pools.add(pool);
        return pool;
    }

    @AfterEach
    void stopPools() {
        pools.forEach(ExecutorService::shutdownNow);
        services.forEach(LibraryService::close);
        services.clear();
    }

    private LibraryService library() {
        LibraryService library = new LibraryService(temp.resolve("library.db"), false);
        services.add(library);
        return library;
    }

    private static LibraryItem item(String id, String title) {
        return itemAt(id, title, "2026-11-22T20:00:00Z");
    }

    private static LibraryItem itemAt(String id, String title, String savedAt) {
        return new LibraryItem(id, "movie", title, "Christopher Nolan", 2010,
                "Science Fiction · 2h 28m", "8.4",
                "https://image.tmdb.org/t/p/w500/" + id + ".jpg", "A dream heist.",
                true, false, LibraryItem.WANT, 0, "", savedAt);
    }

    /**
     * Drive the artwork drain the way the page does: poll until it answers −1.
     * The prefetch runs on the IO pool, so a single poll can legitimately report
     * outstanding work.
     */
    private static void drain(LibraryController controller) {
        for (int attempt = 0; attempt < 500; attempt++) {
            if (controller.pollLibraryArt() == -1) {
                return;
            }
            try {
                Thread.sleep(5);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                fail("Interrupted while draining artwork");
            }
        }
        fail("The artwork drain never completed");
    }

    /** Every artwork URL becomes a fake data URI, so no network is touched. */
    private static final LibraryArtFetcher STUB_ART =
            (form, artUrl) -> Option.of("data:image/jpeg;base64," + form);

    /** A failing URL yields None, which the drain must count as skipped. */
    private static final LibraryArtFetcher FLAKY_ART =
            (form, artUrl) -> artUrl.contains("bad") ? Option.none() : Option.of("data:image/jpeg;base64,x");

    /** EventEmitter that captures emitted events instead of talking to a webview. */
    static class TestEventEmitter extends EventEmitter {
        final List<KremaEvent> emitted = new ArrayList<>();

        TestEventEmitter() {
            super(null);
        }

        @Override
        public void emit(String name, Object payload) {
            emitted.add(new KremaEvent(name, payload));
        }
    }

    @Test
    void loadOnAnEmptyStoreAnswersOkWithNoItems() {
        var controller = new LibraryController(library(), STUB_ART, pool());

        LibraryReply reply = controller.loadLibrary();

        assertEquals("ok", reply.status());
        assertNull(reply.error());
        assertEquals(List.of(), reply.items());
        assertEquals(-1, controller.refreshLibraryArt());
        assertEquals(-1, controller.pollLibraryArt());
    }

    @Test
    void loadingTheLibraryDoesNotStartArtworkOnItsOwn() {
        var controller = new LibraryController(library(), STUB_ART, pool());
        controller.saveLibraryItem(item("1", "Inception"));

        controller.loadLibrary();

        // Launch must not download artwork the user never asked to see.
        assertEquals(-1, controller.pollLibraryArt());
    }

    @Test
    void saveThenLoadReturnsTheWholeLibraryNewestFirst() {
        var controller = new LibraryController(library(), STUB_ART, pool());

        controller.saveLibraryItem(itemAt("1", "Inception", "2026-11-01T20:00:00Z"));
        LibraryReply reply = controller.saveLibraryItem(itemAt("2", "Interstellar", "2026-11-22T20:00:00Z"));

        assertEquals("ok", reply.status());
        assertEquals(List.of("Interstellar", "Inception"),
                reply.items().stream().map(LibraryItem::title).toList());
        assertEquals(2, controller.loadLibrary().items().size());
    }

    @Test
    void saveWithoutAnIdIsRefused() {
        var controller = new LibraryController(library(), STUB_ART, pool());

        LibraryReply reply = controller.saveLibraryItem(item("  ", "Nameless"));

        assertEquals("error", reply.status());
        assertTrue(reply.error().contains("id"));
        assertEquals(List.of(), reply.items());
    }

    @Test
    void removeDropsTheItemAndReturnsTheRest() {
        var controller = new LibraryController(library(), STUB_ART, pool());
        controller.saveLibraryItem(item("1", "Inception"));
        controller.saveLibraryItem(item("2", "Interstellar"));

        LibraryReply reply = controller.removeLibraryItem("movie:1");

        assertEquals("ok", reply.status());
        assertEquals(List.of("Interstellar"),
                reply.items().stream().map(LibraryItem::title).toList());
    }

    @Test
    void removeWithoutAKeyIsRefused() {
        var controller = new LibraryController(library(), STUB_ART, pool());

        assertEquals("error", controller.removeLibraryItem(" ").status());
        assertEquals("error", controller.removeLibraryItem(null).status());
    }

    @Test
    void artworkStreamsThroughTheDrainAsKeyedEvents() {
        var controller = new LibraryController(library(), STUB_ART, pool());
        var emitter = new TestEventEmitter();
        controller.setEventEmitter(emitter);

        controller.saveLibraryItem(item("1", "Inception"));
        controller.saveLibraryItem(item("2", "Interstellar"));

        assertEquals(2, controller.refreshLibraryArt());
        drain(controller);

        assertEquals(2, emitter.emitted.size());
        assertTrue(emitter.emitted.stream().allMatch(e -> e.name().equals("libraryArt")));
        List<String> keys = emitter.emitted.stream()
                .map(e -> (Map<?, ?>) e.payload())
                .map(payload -> String.valueOf(payload.get("id")))
                .sorted()
                .toList();
        assertEquals(List.of("movie:1", "movie:2"), keys);
        assertTrue(emitter.emitted.stream()
                .map(e -> (Map<?, ?>) e.payload())
                .allMatch(payload -> String.valueOf(payload.get("dataUri"))
                        .startsWith("data:image/jpeg")));
    }

    @Test
    void aSecondOpenServesTheCachedPosterWithoutFetchingAgain() {
        LibraryService library = library();
        byte[] bytes = {1, 2, 3, 4};
        String uri = "data:image/jpeg;base64," + Base64.getEncoder().encodeToString(bytes);
        AtomicInteger calls = new AtomicInteger();
        LibraryArtFetcher counting = (form, artUrl) -> {
            calls.incrementAndGet();
            return Option.of(uri);
        };

        var first = new LibraryController(library, counting, pool());
        var firstEmitter = new TestEventEmitter();
        first.setEventEmitter(firstEmitter);
        first.saveLibraryItem(item("1", "Inception"));

        assertEquals(1, first.refreshLibraryArt());
        drain(first);

        assertEquals(1, calls.get());
        assertEquals(uri, ((Map<?, ?>) firstEmitter.emitted.get(0).payload()).get("dataUri"));

        // Same database, a fetcher that must never run: the BLOB is the cache.
        LibraryArtFetcher never = (form, artUrl) -> {
            fail("a cached poster must not be fetched again");
            return Option.none();
        };
        var second = new LibraryController(library, never, pool());
        var secondEmitter = new TestEventEmitter();
        second.setEventEmitter(secondEmitter);

        assertEquals(1, second.refreshLibraryArt());
        drain(second);

        assertEquals(uri, ((Map<?, ?>) secondEmitter.emitted.get(0).payload()).get("dataUri"));
    }

    @Test
    void aFailedArtworkFetchCountsAsSkippedAndStillCompletes() {
        var controller = new LibraryController(library(), FLAKY_ART, pool());
        controller.setEventEmitter(new TestEventEmitter());
        controller.saveLibraryItem(new LibraryItem("bad", "movie", "Bad Art", "", 2010,
                "", "", "https://example.test/bad.jpg", "", true, false,
                LibraryItem.WANT, 0, "", "2026-11-22T20:00:00Z"));
        controller.saveLibraryItem(item("1", "Inception"));

        assertEquals(2, controller.refreshLibraryArt());
        drain(controller);
    }

    @Test
    void anItemWithoutArtworkNeverEntersTheStream() {
        var controller = new LibraryController(library(), STUB_ART, pool());
        var emitter = new TestEventEmitter();
        controller.setEventEmitter(emitter);

        controller.saveLibraryItem(new LibraryItem("1", "movie", "No Art", "", 2010,
                "", "", "", "", true, false, LibraryItem.WANT, 0, "", ""));

        assertEquals(-1, controller.refreshLibraryArt());
        assertEquals(-1, controller.pollLibraryArt());
        assertEquals(List.of(), emitter.emitted);
    }

    @Test
    void aLoadWithNoEmitterStillCompletesTheDrain() {
        var controller = new LibraryController(library(), STUB_ART, pool());
        controller.saveLibraryItem(item("1", "Inception"));
        controller.refreshLibraryArt();

        drain(controller);
    }

    /**
     * The real IPC seam: Krema deserializes a single POJO argument from the
     * whole args object with Jackson, so the page's draft (which omits the
     * list fields) must bind to {@link LibraryItem} and land in SQLite. This is
     * the path a detail page's save button takes; a record that Jackson cannot
     * construct would arrive as null and the save would silently fail.
     */
    @Test
    void thePagesSavePayloadBindsToTheRecordAndLandsInTheLibrary() throws Exception {
        var controller = new LibraryController(library(), STUB_ART, pool());
        var registry = new build.krema.core.CommandRegistry();
        registry.register(controller);

        // Exactly what movieDraft() sends: no watchlist/favorite/status/note.
        String draft = """
                {"id":"27205","form":"movie","title":"Inception",
                 "creator":"Christopher Nolan","year":2010,
                 "meta":"Science Fiction · 2h 28m","rating":"8.4",
                 "artUrl":"https://image.tmdb.org/t/p/w500/poster.jpg",
                 "overview":"A dream heist."}
                """;
        var request = new build.krema.core.ipc.IpcHandler.IpcRequest(
                "saveLibraryItem", build.krema.core.util.Json.mapper().readTree(draft));

        Object reply = registry.invoke(request);

        assertInstanceOf(LibraryReply.class, reply);
        LibraryReply saved = (LibraryReply) reply;
        assertEquals("ok", saved.status());
        assertEquals(1, saved.items().size());
        assertEquals("Inception", saved.items().get(0).title());
        assertEquals("movie:27205", saved.items().get(0).key());
        assertEquals(LibraryItem.WANT, saved.items().get(0).status());

        LibraryReply loaded = (LibraryReply) registry.invoke(
                new build.krema.core.ipc.IpcHandler.IpcRequest("loadLibrary", null));
        assertEquals(1, loaded.items().size());
        assertEquals("movie:27205", loaded.items().get(0).key());
    }

    // ------------------------------------------------------------ collections

    private static LibraryItem favorite(String id, String title) {
        return new LibraryItem(id, "movie", title, "Christopher Nolan", 2010,
                "Science Fiction · 2h 28m", "8.4",
                "https://image.tmdb.org/t/p/w500/" + id + ".jpg", "A dream heist.",
                true, true, LibraryItem.WANT, 0, "", "2026-11-22T20:00:00Z");
    }

    private static LibraryItem saved(String id, String title) {
        return new LibraryItem(id, "movie", title, "Christopher Nolan", 2010,
                "Science Fiction · 2h 28m", "8.4",
                "https://image.tmdb.org/t/p/w500/" + id + ".jpg", "A dream heist.",
                true, false, LibraryItem.WANT, 0, "", "2026-11-22T20:00:00Z");
    }

    @Test
    void aCollectionReplyCarriesTheShelfAndItsMembers() {
        var controller = new LibraryController(library(), STUB_ART, pool());
        controller.saveLibraryItem(favorite("1", "Inception"));

        LibraryReply created = controller.saveCollection(
                new CollectionDraft("", "Neon Noir", "pink", "Rain and chrome."));

        assertEquals("ok", created.status());
        assertEquals(1, created.collections().size());
        assertEquals("Neon Noir", created.collections().get(0).name());
        long id = created.collections().get(0).id();

        LibraryReply filed = controller.setCollectionMember(id, "movie:1", true);

        assertEquals("ok", filed.status());
        assertEquals(List.of(id), filed.items().get(0).collectionIds());
        assertEquals(List.of(id), filed.collections().get(0).memberIds());
    }

    @Test
    void aSavedRowJoinsACollectionWithoutAStar() {
        var controller = new LibraryController(library(), STUB_ART, pool());
        controller.saveLibraryItem(saved("1", "Inception"));
        long id = controller.saveCollection(
                        new CollectionDraft("", "Neon Noir", "pink", ""))
                .collections().get(0).id();

        LibraryReply filed = controller.setCollectionMember(id, "movie:1", true);

        assertEquals("ok", filed.status());
        assertFalse(filed.items().get(0).favorite());
        assertEquals(List.of(id), filed.items().get(0).collectionIds());
        assertEquals(List.of(id), filed.collections().get(0).memberIds());
    }

    @Test
    void aTakenCollectionNameIsAnErrorReply() {
        var controller = new LibraryController(library(), STUB_ART, pool());
        controller.saveCollection(new CollectionDraft("", "Neon Noir", "pink", ""));

        LibraryReply duplicate = controller.saveCollection(
                new CollectionDraft("", "Neon Noir", "cyan", ""));

        assertEquals("error", duplicate.status());
        assertTrue(duplicate.error().contains("already taken"), duplicate.error());
    }

    @Test
    void deletingACollectionUnfilesItsItemsButKeepsThemSaved() {
        var controller = new LibraryController(library(), STUB_ART, pool());
        controller.saveLibraryItem(favorite("1", "Inception"));
        long id = controller.saveCollection(new CollectionDraft("", "Neon Noir", "pink", ""))
                .collections().get(0).id();
        controller.setCollectionMember(id, "movie:1", true);

        LibraryReply deleted = controller.deleteCollection(id);

        assertEquals("ok", deleted.status());
        assertEquals(1, deleted.items().size());
        assertEquals(List.of(), deleted.items().get(0).collectionIds());
        assertTrue(deleted.collections().isEmpty());
    }
}
