package vangogh.home;

import build.krema.core.util.Json;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/**
 * The cached Home set is the launch screen's only state. A missing, corrupt, or
 * stale file must never stop the app: every unreadable case falls back to the
 * shipped sample, and only a complete set is ever written.
 */
class HomeSetStoreTest {

    @TempDir
    Path temp;

    private static final ObjectMapper MAPPER = Json.mapper();

    private Path file() {
        return temp.resolve(".van-gogh").resolve("home.json");
    }

    private static HomeSet set(String builtAt, String movieTitle) throws Exception {
        JsonNode rows = MAPPER.readTree("""
                {
                  "movie": [{"id": 27205, "title": "%s", "posterUrl": "https://example.test/m.jpg"}],
                  "music": [{"id": "1001", "title": "Heroes", "posterUrl": "https://example.test/a.jpg"}],
                  "book":  [{"workKey": "OL1W", "title": "Piranesi", "coverUrl": "https://example.test/b.jpg"}],
                  "game":  [{"id": 1234, "game_title": "Hades", "posterUrl": "https://example.test/g.jpg"}]
                }
                """.formatted(movieTitle));
        return new HomeSet(HomeSet.VERSION, builtAt,
                List.of(new HomeSet.Seed("movie", "Inception", "Christopher Nolan")), rows);
    }

    @Test
    void aSavedSetRoundTripsThroughTheFile() throws Exception {
        HomeSetStore store = new HomeSetStore(file());
        HomeSet original = set("2026-12-01T09:00:00Z", "Inception");

        assertTrue(store.save(original).isRight());

        HomeSet loaded = store.load().get();
        assertEquals(HomeSet.VERSION, loaded.version());
        assertEquals("2026-12-01T09:00:00Z", loaded.builtAt());
        assertEquals(List.of(new HomeSet.Seed("movie", "Inception", "Christopher Nolan")), loaded.seeds());
        assertEquals("Inception", loaded.rows().path("movie").get(0).path("title").asText());
        assertEquals("Hades", loaded.rows().path("game").get(0).path("game_title").asText());
    }

    @Test
    void aMissingFileReadsAsTheShippedSample() {
        HomeSet loaded = new HomeSetStore(file()).load().get();

        assertTrue(loaded.hasEveryForm());
        assertFalse(loaded.rows().path("movie").isEmpty());
        // The sample is read in place; a first launch writes nothing.
        assertFalse(Files.exists(file()));
    }

    @Test
    void aCorruptFileFallsBackToTheSample() throws Exception {
        Files.createDirectories(file().getParent());
        Files.writeString(file(), "{ this is not json", StandardCharsets.UTF_8);

        HomeSet loaded = new HomeSetStore(file()).load().get();

        assertTrue(loaded.hasEveryForm());
        assertFalse(loaded.rows().path("music").isEmpty());
    }

    @Test
    void aFileFromAnotherVersionIsIgnored() throws Exception {
        Files.createDirectories(file().getParent());
        Files.writeString(file(), """
                {"version": 99, "builtAt": "2020-01-01T00:00:00Z", "seeds": [],
                 "rows": {"movie": [], "music": [], "book": [], "game": []}}
                """, StandardCharsets.UTF_8);

        HomeSet loaded = new HomeSetStore(file()).load().get();

        assertEquals(HomeSet.VERSION, loaded.version());
        assertFalse(loaded.rows().path("movie").isEmpty());
    }

    @Test
    void aSetMissingAFormIsRefusedBeforeAnyIo() throws Exception {
        HomeSetStore store = new HomeSetStore(file());
        JsonNode rows = MAPPER.readTree("""
                {"movie": [], "music": [], "book": []}
                """);

        var result = store.save(new HomeSet(HomeSet.VERSION, "", List.of(), rows));

        assertTrue(result.isLeft());
        assertFalse(Files.exists(file()));
    }

    @Test
    void savingReplacesTheOldFileInOnePiece() throws Exception {
        HomeSetStore store = new HomeSetStore(file());
        assertTrue(store.save(set("2026-12-01T09:00:00Z", "Inception")).isRight());
        assertTrue(store.save(set("2026-12-02T09:00:00Z", "Interstellar")).isRight());

        HomeSet loaded = store.load().get();
        assertEquals("2026-12-02T09:00:00Z", loaded.builtAt());
        assertEquals("Interstellar", loaded.rows().path("movie").get(0).path("title").asText());

        // The temp file is renamed into place, never left behind.
        try (var entries = Files.list(file().getParent())) {
            assertTrue(entries.noneMatch(path -> path.getFileName().toString().endsWith(".tmp")));
        }
    }

    @Test
    void saveStampsTheCurrentVersion() throws Exception {
        HomeSetStore store = new HomeSetStore(file());
        HomeSet unstamped = set("2026-12-01T09:00:00Z", "Inception");
        HomeSet result = store.save(new HomeSet(0, unstamped.builtAt(), unstamped.seeds(), unstamped.rows())).get();

        assertEquals(HomeSet.VERSION, result.version());
        assertEquals(HomeSet.VERSION, store.load().get().version());
    }
}
