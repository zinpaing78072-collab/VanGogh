package vangogh.controller;

import build.krema.core.event.EventEmitter;
import build.krema.core.event.KremaEvent;
import build.krema.core.util.Json;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.vavr.control.Option;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.home.HomeArtStore;
import vangogh.home.HomeSet;
import vangogh.home.HomeSetStore;
import vangogh.home.HomeSnapshot;
import vangogh.library.LibraryArtFetcher;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Home IPC. Loading and saving are synchronous; only artwork streams, so these
 * tests drive the drain the way the page does — poll until it answers −1.
 */
class HomeControllerTest {

    @TempDir
    Path temp;

    private final List<ExecutorService> pools = new ArrayList<>();

    @AfterEach
    void stopPools() {
        pools.forEach(ExecutorService::shutdownNow);
    }

    private ExecutorService pool() {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        pools.add(pool);
        return pool;
    }

    private HomeSetStore store() {
        return new HomeSetStore(temp.resolve("home.json"));
    }

    private HomeArtStore artStore() {
        return new HomeArtStore(temp.resolve("home-art.json"));
    }

    private HomeController controller(LibraryArtFetcher fetcher) {
        return new HomeController(store(), artStore(), fetcher, pool());
    }

    private static final ObjectMapper MAPPER = Json.mapper();

    private static HomeSet set(String builtAt, String movieUrl) throws Exception {
        JsonNode rows = MAPPER.readTree("""
                {
                  "movie": [{"id": 27205, "title": "Inception", "posterUrl": "%s"},
                            {"id": 157336, "title": "Interstellar", "posterUrl": ""}],
                  "music": [{"id": "1001", "title": "Heroes", "posterUrl": "https://example.test/a.jpg"}],
                  "book":  [{"workKey": "OL1W", "title": "Piranesi", "coverUrl": "https://example.test/b.jpg"}],
                  "game":  [{"id": 1234, "game_title": "Hades", "posterUrl": "https://example.test/g.jpg"}]
                }
                """.formatted(movieUrl));
        return new HomeSet(HomeSet.VERSION, builtAt,
                List.of(new HomeSet.Seed("movie", "Inception", "Christopher Nolan")), rows);
    }

    private static final LibraryArtFetcher STUB_ART =
            (form, artUrl) -> Option.of("data:image/jpeg;base64," + form);

    private static final LibraryArtFetcher FLAKY_ART =
            (form, artUrl) -> artUrl.contains("bad") ? Option.none() : Option.of("data:image/jpeg;base64,x");

    /** Counts what the network would have been asked for. */
    static class CountingArt implements LibraryArtFetcher {
        final AtomicInteger calls = new AtomicInteger();

        @Override
        public Option<String> fetch(String form, String artUrl) {
            calls.incrementAndGet();
            return Option.of("data:image/jpeg;base64," + form + ":" + artUrl.hashCode());
        }
    }

    /** Skips a "bad" URL on its first call and serves it after: a transient miss. */
    static class FlakyOnceArt implements LibraryArtFetcher {
        final List<String> calls = new java.util.concurrent.CopyOnWriteArrayList<>();
        private final Set<String> failed = ConcurrentHashMap.newKeySet();

        @Override
        public Option<String> fetch(String form, String artUrl) {
            calls.add(artUrl);
            boolean first = artUrl.contains("bad") && failed.add(artUrl);
            return first ? Option.none() : Option.of("data:image/jpeg;base64," + form);
        }
    }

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

    private static void drain(HomeController controller) {
        for (int attempt = 0; attempt < 500; attempt++) {
            if (controller.pollHomeArt() == -1) {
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

    @Test
    void loadOnAFirstLaunchAnswersTheShippedSample() {
        HomeSnapshot loaded = controller(STUB_ART).loadHomeSet();

        assertNotNull(loaded);
        assertTrue(loaded.set().hasEveryForm());
        assertFalse(loaded.set().rows().path("movie").isEmpty());
        assertTrue(loaded.art().isEmpty(), "nothing is cached on a first launch");
    }

    @Test
    void loadingTheSetDoesNotStartArtworkOnItsOwn() {
        HomeController controller = controller(STUB_ART);

        controller.loadHomeSet();

        assertEquals(-1, controller.pollHomeArt());
    }

    @Test
    void aSavedSetIsWhatTheNextLaunchLoads() throws Exception {
        HomeSetStore store = store();
        HomeController controller = controller(STUB_ART);

        assertEquals("ok", controller.saveHomeSet(set("2026-12-02T09:00:00Z",
                "https://example.test/m.jpg")).status());

        HomeSnapshot loaded = controller.loadHomeSet();
        assertEquals("2026-12-02T09:00:00Z", loaded.set().builtAt());
        assertEquals("Inception", loaded.set().rows().path("movie").get(0).path("title").asText());
    }

    @Test
    void anIncompleteSetIsRefusedAndTheOldOneStays() throws Exception {
        HomeController controller = controller(STUB_ART);
        controller.saveHomeSet(set("2026-12-01T09:00:00Z", "https://example.test/m.jpg"));

        JsonNode rows = MAPPER.readTree("{\"movie\": [], \"music\": []}");
        var reply = controller.saveHomeSet(new HomeSet(HomeSet.VERSION, "", List.of(), rows));

        assertEquals("error", reply.status());
        assertNotNull(reply.error());
        assertTrue(reply.art().isEmpty());
        assertEquals("2026-12-01T09:00:00Z", controller.loadHomeSet().set().builtAt());
    }

    @Test
    void theDrainEmitsOneEventPerArtworkUrlKeyedByFormAndId() throws Exception {
        store().save(set("2026-12-01T09:00:00Z", "https://example.test/m.jpg"));
        HomeController controller = controller(STUB_ART);
        var emitter = new TestEventEmitter();
        controller.setEventEmitter(emitter);

        controller.loadHomeSet();
        assertEquals(4, controller.refreshHomeArt("2026-12-01T09:00:00Z"));
        drain(controller);

        assertEquals(4, emitter.emitted.size());
        assertTrue(emitter.emitted.stream().allMatch(event -> event.name().equals("homeArt")));
        List<String> keys = emitter.emitted.stream()
                .map(event -> (Map<?, ?>) event.payload())
                .map(payload -> String.valueOf(payload.get("id")))
                .sorted()
                .toList();
        assertEquals(List.of("book:OL1W", "game:1234", "movie:27205", "music:1001"), keys);
        assertTrue(emitter.emitted.stream()
                .map(event -> (Map<?, ?>) event.payload())
                .allMatch(payload -> String.valueOf(payload.get("dataUri"))
                        .startsWith("data:image/jpeg")));
    }

    @Test
    void aRowWithoutArtworkNeverEntersTheStream() throws Exception {
        store().save(set("2026-12-01T09:00:00Z", ""));
        HomeController controller = controller(STUB_ART);
        var emitter = new TestEventEmitter();
        controller.setEventEmitter(emitter);

        controller.loadHomeSet();
        assertEquals(3, controller.refreshHomeArt("2026-12-01T09:00:00Z"));
        drain(controller);

        assertTrue(emitter.emitted.stream()
                .map(event -> (Map<?, ?>) event.payload())
                .noneMatch(payload -> String.valueOf(payload.get("id")).equals("movie:27205")));
    }

    @Test
    void aFailedFetchCountsAsSkippedAndStillCompletes() throws Exception {
        store().save(set("2026-12-01T09:00:00Z", "https://example.test/bad.jpg"));
        HomeController controller = controller(FLAKY_ART);
        var emitter = new TestEventEmitter();
        controller.setEventEmitter(emitter);

        controller.loadHomeSet();
        assertEquals(4, controller.refreshHomeArt("2026-12-01T09:00:00Z"));
        drain(controller);

        assertEquals(3, emitter.emitted.size());
    }

    @Test
    void theNextLaunchPaintsTheCachedArtworkWithTheSet() throws Exception {
        store().save(set("2026-12-01T09:00:00Z", "https://example.test/m.jpg"));
        CountingArt network = new CountingArt();
        HomeController first = controller(network);

        first.loadHomeSet();
        first.refreshHomeArt("2026-12-01T09:00:00Z");
        drain(first);
        assertEquals(4, network.calls.get());

        // A second controller is a second launch: same files, fresh process.
        HomeController second = controller(network);
        HomeSnapshot loaded = second.loadHomeSet();

        assertEquals(4, loaded.art().size(), "the launch carries the images");
        assertEquals("data:image/jpeg", loaded.art().get("movie:27205").substring(0, 15));
        assertEquals(-1, second.refreshHomeArt("2026-12-01T09:00:00Z"),
                "every card is cached, so nothing is fetched");
        assertEquals(4, network.calls.get(), "no image is downloaded twice");
    }

    @Test
    void aNewSetPrunesTheArtworkItCanNoLongerShow() throws Exception {
        store().save(set("2026-12-01T09:00:00Z", "https://example.test/m.jpg"));
        HomeController controller = controller(STUB_ART);
        controller.loadHomeSet();
        controller.refreshHomeArt("2026-12-01T09:00:00Z");
        drain(controller);

        // The new set keeps the movie and drops music, book and game.
        JsonNode rows = MAPPER.readTree("""
                {
                  "movie": [{"id": 27205, "title": "Inception", "posterUrl": "https://example.test/m.jpg"}],
                  "music": [], "book": [], "game": []
                }
                """);
        var reply = controller.saveHomeSet(new HomeSet(HomeSet.VERSION,
                "2026-12-02T09:00:00Z", List.of(), rows));

        assertEquals("ok", reply.status());
        assertEquals(Map.of("movie:27205", "data:image/jpeg;base64,movie"), reply.art());
        assertEquals(Map.of("movie:27205", "data:image/jpeg;base64,movie"),
                artStore().load(), "the file is pruned too");
    }

    @Test
    void aCorruptArtworkFileIsIgnoredAndTheStreamRefills() throws Exception {
        store().save(set("2026-12-01T09:00:00Z", "https://example.test/m.jpg"));
        Files.writeString(temp.resolve("home-art.json"), "{not json",
                StandardCharsets.UTF_8);
        HomeController controller = controller(STUB_ART);

        HomeSnapshot loaded = controller.loadHomeSet();

        assertTrue(loaded.art().isEmpty());
        assertEquals(4, controller.refreshHomeArt("2026-12-01T09:00:00Z"));
    }

    @Test
    void aHandEditedEntryThatIsNotAnImageIsDropped() throws Exception {
        store().save(set("2026-12-01T09:00:00Z", "https://example.test/m.jpg"));
        Files.writeString(temp.resolve("home-art.json"), """
                {"version": 1, "builtAt": "", "art": {
                  "movie:27205": "javascript:alert(1)",
                  "music:1001": "data:image/jpeg;base64,ok"
                }}
                """, StandardCharsets.UTF_8);
        HomeController controller = controller(STUB_ART);

        HomeSnapshot loaded = controller.loadHomeSet();

        assertEquals(Map.of("music:1001", "data:image/jpeg;base64,ok"), loaded.art());
        assertEquals(3, controller.refreshHomeArt("2026-12-01T09:00:00Z"),
                "the dropped entry is fetched again");
    }

    @Test
    void aRetryStillDrainsTheSetOnScreenAfterANewPrintIsSaved() throws Exception {
        store().save(set("2026-12-01T09:00:00Z", "https://example.test/bad.jpg"));
        FlakyOnceArt art = new FlakyOnceArt();
        HomeController controller = controller(art);
        var emitter = new TestEventEmitter();
        controller.setEventEmitter(emitter);

        controller.loadHomeSet();
        assertEquals(4, controller.refreshHomeArt("2026-12-01T09:00:00Z"));
        drain(controller);
        assertEquals(3, emitter.emitted.size(), "the first pass skips the bad poster");
        art.calls.clear();

        // Surprise prints the next set while the page still shows this one.
        JsonNode rows = MAPPER.readTree("""
                {
                  "movie": [{"id": 603, "title": "The Matrix", "posterUrl": "https://example.test/next.jpg"}],
                  "music": [], "book": [], "game": []
                }
                """);
        assertEquals("ok", controller.saveHomeSet(new HomeSet(HomeSet.VERSION,
                "2026-12-02T09:00:00Z", List.of(), rows)).status());

        // The re-arm answers for the set on screen, not the one just saved: its
        // failed poster is fetched again, and the images that already landed
        // are not downloaded a second time.
        assertEquals(1, controller.refreshHomeArt("2026-12-01T09:00:00Z"));
        drain(controller);

        assertEquals(List.of("https://example.test/bad.jpg"), art.calls);
        List<String> keys = emitter.emitted.stream()
                .map(event -> String.valueOf(((Map<?, ?>) event.payload()).get("id")))
                .toList();
        assertTrue(keys.contains("movie:27205"), "the card on screen fills: " + keys);
    }

    @Test
    void anUnknownSetNameFallsBackToTheLatestSet() throws Exception {
        store().save(set("2026-12-01T09:00:00Z", "https://example.test/m.jpg"));
        HomeController controller = controller(STUB_ART);
        controller.loadHomeSet();

        assertEquals(4, controller.refreshHomeArt("not-a-set"));
    }
}
