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
import vangogh.home.HomeSet;
import vangogh.home.HomeSetStore;
import vangogh.library.LibraryArtFetcher;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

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
        var controller = new HomeController(store(), STUB_ART, pool());

        HomeSet loaded = controller.loadHomeSet();

        assertNotNull(loaded);
        assertTrue(loaded.hasEveryForm());
        assertFalse(loaded.rows().path("movie").isEmpty());
    }

    @Test
    void loadingTheSetDoesNotStartArtworkOnItsOwn() throws Exception {
        HomeSetStore store = store();
        store.save(set("2026-12-01T09:00:00Z", "https://example.test/m.jpg"));
        var controller = new HomeController(store, STUB_ART, pool());

        controller.loadHomeSet();

        assertEquals(-1, controller.pollHomeArt());
    }

    @Test
    void aSavedSetIsWhatTheNextLaunchLoads() throws Exception {
        HomeSetStore store = store();
        var controller = new HomeController(store, STUB_ART, pool());

        assertEquals("ok", controller.saveHomeSet(set("2026-12-02T09:00:00Z",
                "https://example.test/m.jpg")).status());

        HomeSet loaded = controller.loadHomeSet();
        assertEquals("2026-12-02T09:00:00Z", loaded.builtAt());
        assertEquals("Inception", loaded.rows().path("movie").get(0).path("title").asText());
    }

    @Test
    void anIncompleteSetIsRefusedAndTheOldOneStays() throws Exception {
        HomeSetStore store = store();
        var controller = new HomeController(store, STUB_ART, pool());
        controller.saveHomeSet(set("2026-12-01T09:00:00Z", "https://example.test/m.jpg"));

        JsonNode rows = MAPPER.readTree("{\"movie\": [], \"music\": []}");
        var reply = controller.saveHomeSet(new HomeSet(HomeSet.VERSION, "", List.of(), rows));

        assertEquals("error", reply.status());
        assertNotNull(reply.error());
        assertEquals("2026-12-01T09:00:00Z", controller.loadHomeSet().builtAt());
    }

    @Test
    void theDrainEmitsOneEventPerArtworkUrlKeyedByFormAndId() throws Exception {
        HomeSetStore store = store();
        store.save(set("2026-12-01T09:00:00Z", "https://example.test/m.jpg"));
        var controller = new HomeController(store, STUB_ART, pool());
        var emitter = new TestEventEmitter();
        controller.setEventEmitter(emitter);

        controller.loadHomeSet();
        assertEquals(4, controller.refreshHomeArt());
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
        HomeSetStore store = store();
        store.save(set("2026-12-01T09:00:00Z", ""));
        var controller = new HomeController(store, STUB_ART, pool());
        var emitter = new TestEventEmitter();
        controller.setEventEmitter(emitter);

        controller.loadHomeSet();
        assertEquals(3, controller.refreshHomeArt());
        drain(controller);

        assertTrue(emitter.emitted.stream()
                .map(event -> (Map<?, ?>) event.payload())
                .noneMatch(payload -> String.valueOf(payload.get("id")).equals("movie:27205")));
    }

    @Test
    void aFailedFetchCountsAsSkippedAndStillCompletes() throws Exception {
        HomeSetStore store = store();
        store.save(set("2026-12-01T09:00:00Z", "https://example.test/bad.jpg"));
        var controller = new HomeController(store, FLAKY_ART, pool());
        var emitter = new TestEventEmitter();
        controller.setEventEmitter(emitter);

        controller.loadHomeSet();
        assertEquals(4, controller.refreshHomeArt());
        drain(controller);

        assertEquals(3, emitter.emitted.size());
    }

    @Test
    void aSecondRefreshRestartsTheStreamForTheSameSet() throws Exception {
        HomeSetStore store = store();
        store.save(set("2026-12-01T09:00:00Z", "https://example.test/m.jpg"));
        var controller = new HomeController(store, STUB_ART, pool());
        var emitter = new TestEventEmitter();
        controller.setEventEmitter(emitter);

        controller.loadHomeSet();
        assertEquals(4, controller.refreshHomeArt());
        drain(controller);
        assertEquals(4, controller.refreshHomeArt());
        drain(controller);

        assertEquals(8, emitter.emitted.size());
    }
}
