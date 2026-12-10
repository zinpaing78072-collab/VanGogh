package vangogh.searches;

import build.krema.core.util.Json;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Saved searches are local state, not launch state: anything unreadable reads
 * as "no saved searches", and only complete entries are ever written.
 */
class SavedSearchStoreTest {

    @TempDir
    Path temp;

    private static final ObjectMapper MAPPER = Json.mapper();

    private Path file() {
        return temp.resolve(".van-gogh").resolve("searches.json");
    }

    private static JsonNode shelves(String movieTitle) throws Exception {
        return MAPPER.readTree("""
                {
                  "movie": [{"id": 27205, "title": "%s", "posterUrl": "https://example.test/m.jpg"}],
                  "music": [{"id": "1001", "title": "Heroes", "posterUrl": "https://example.test/a.jpg"}],
                  "book":  [{"workKey": "OL1W", "title": "Piranesi", "coverUrl": "https://example.test/b.jpg"}],
                  "game":  [{"id": 1234, "game_title": "Hades", "posterUrl": "https://example.test/g.jpg"}]
                }
                """.formatted(movieTitle));
    }

    private static SavedSearch entry(String id, String name, JsonNode shelves) {
        return new SavedSearch(id, name, "rainy night", "home", "search",
                "2026-12-01T09:00:00Z", shelves,
                Map.of("movie:27205", "data:image/jpeg;base64,abc"));
    }

    @Test
    void anEntryRoundTripsThroughTheFile() throws Exception {
        SavedSearchStore store = new SavedSearchStore(file());
        SavedSearch original = entry("s1", "tokyo, after rain", shelves("Inception"));

        assertTrue(store.save(List.of(original)).isRight());

        List<SavedSearch> loaded = store.load();
        assertEquals(1, loaded.size());
        SavedSearch row = loaded.get(0);
        assertEquals("s1", row.id());
        assertEquals("tokyo, after rain", row.name());
        assertEquals("home", row.scope());
        assertEquals("search", row.kind());
        assertEquals("2026-12-01T09:00:00Z", row.savedAt());
        assertEquals("Inception", row.shelves().path("movie").get(0).path("title").asText());
        assertEquals("data:image/jpeg;base64,abc", row.art().get("movie:27205"));
    }

    @Test
    void aMissingFileReadsAsNoSearches() {
        assertTrue(new SavedSearchStore(file()).load().isEmpty());
        assertFalse(Files.exists(file()));
    }

    @Test
    void aCorruptFileReadsAsNoSearches() throws Exception {
        Files.createDirectories(file().getParent());
        Files.writeString(file(), "{ this is not json", StandardCharsets.UTF_8);

        assertTrue(new SavedSearchStore(file()).load().isEmpty());
    }

    @Test
    void aFileFromAnotherVersionIsIgnored() throws Exception {
        Files.createDirectories(file().getParent());
        Files.writeString(file(), """
                {"version": 99, "searches": [
                  {"id": "s1", "name": "old", "query": "", "scope": "home", "kind": "search",
                   "savedAt": "", "shelves": {"movie": [], "music": [], "book": [], "game": []},
                   "art": {}}
                ]}
                """, StandardCharsets.UTF_8);

        assertTrue(new SavedSearchStore(file()).load().isEmpty());
    }

    @Test
    void aTabEntryNeedsOnlyItsOwnShelf() throws Exception {
        SavedSearchStore store = new SavedSearchStore(file());
        JsonNode onlyMovies = MAPPER.readTree("""
                {"movie": [{"id": 1, "title": "Heat"}]}
                """);
        SavedSearch tab = new SavedSearch("s2", "movies only", "heat", "movie", "search",
                "2026-12-01T09:00:00Z", onlyMovies, Map.of());

        assertTrue(store.save(List.of(tab)).isRight());
        assertEquals(1, store.load().size());
    }

    @Test
    void aHomeEntryMissingAFormIsRefusedBeforeAnyIo() throws Exception {
        SavedSearchStore store = new SavedSearchStore(file());
        JsonNode threeForms = MAPPER.readTree("""
                {"movie": [], "music": [], "book": []}
                """);

        var result = store.save(List.of(entry("s1", "broken", threeForms)));

        assertTrue(result.isLeft());
        assertFalse(Files.exists(file()));
    }

    @Test
    void artworkThatThePageCannotPaintIsDropped() throws Exception {
        SavedSearchStore store = new SavedSearchStore(file());
        SavedSearch dirty = new SavedSearch("s1", "kept", "", "home", "search", "",
                shelves("Inception"), Map.of(
                        "movie:1", "data:image/jpeg;base64,ok",
                        "poster:1", "data:image/jpeg;base64,wrong-key",
                        "music:2", "https://example.test/not-a-data-uri.jpg",
                        "book:3", "data:image/jpeg;base64," + "x".repeat(1_000_001)));

        store.save(List.of(dirty));

        assertEquals(Map.of("movie:1", "data:image/jpeg;base64,ok"),
                store.load().get(0).art());
    }

    @Test
    void savingReplacesTheOldFileInOnePiece() throws Exception {
        SavedSearchStore store = new SavedSearchStore(file());
        assertTrue(store.save(List.of(entry("s1", "first", shelves("Inception")))).isRight());
        assertTrue(store.save(List.of(entry("s2", "second", shelves("Interstellar")))).isRight());

        List<SavedSearch> loaded = store.load();
        assertEquals(1, loaded.size());
        assertEquals("second", loaded.get(0).name());

        try (var entries = Files.list(file().getParent())) {
            assertTrue(entries.noneMatch(path -> path.getFileName().toString().endsWith(".tmp")));
        }
    }
}
