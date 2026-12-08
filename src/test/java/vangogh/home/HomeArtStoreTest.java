package vangogh.home;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * The artwork cache is an optimisation, never a requirement: a missing,
 * corrupt, stale or hand-edited file must read as "nothing cached", so the
 * launch screen falls back to the network instead of failing. Only image data
 * URIs are kept, and only complete writes land.
 */
class HomeArtStoreTest {

    @TempDir
    Path temp;

    private HomeArtStore store() {
        return new HomeArtStore(temp.resolve("home-art.json"));
    }

    private static Map<String, String> art() {
        Map<String, String> art = new LinkedHashMap<>();
        art.put("movie:27205", "data:image/jpeg;base64,AAAA");
        art.put("book:OL1W", "data:image/png;base64,BBBB");
        return art;
    }

    @Test
    void aSavedMapIsWhatTheNextLaunchLoads() {
        HomeArtStore store = store();

        assertTrue(store.save("2026-12-02T09:00:00Z", art()).isRight());
        assertEquals(art(), store.load());
    }

    @Test
    void aMissingFileIsSimplyAnEmptyCache() {
        assertTrue(store().load().isEmpty());
    }

    @Test
    void aCorruptFileIsIgnored() throws Exception {
        Files.writeString(temp.resolve("home-art.json"), "{\"version\": 1, \"art\":",
                StandardCharsets.UTF_8);

        assertTrue(store().load().isEmpty());
    }

    @Test
    void aFileFromAnotherVersionIsIgnored() throws Exception {
        Files.writeString(temp.resolve("home-art.json"), """
                {"version": 99, "builtAt": "", "art": {"movie:1": "data:image/jpeg;base64,AA"}}
                """, StandardCharsets.UTF_8);

        assertTrue(store().load().isEmpty());
    }

    @Test
    void onlyImageDataUrisWithAFormKeySurvive() throws Exception {
        Files.writeString(temp.resolve("home-art.json"), """
                {"version": 1, "builtAt": "", "art": {
                  "movie:27205": "data:image/jpeg;base64,AA",
                  "movie:1": "javascript:alert(1)",
                  "music:1": "https://example.test/a.jpg",
                  "podcast:1": "data:image/jpeg;base64,AA",
                  "noseparator": "data:image/jpeg;base64,AA",
                  "book:OL1W": "data:image/png;base64,BB"
                }}
                """, StandardCharsets.UTF_8);

        assertEquals(List.of("book:OL1W", "movie:27205"),
                store().load().keySet().stream().sorted().toList());
    }

    @Test
    void savingAnEmptyMapIsHowAStaleCacheIsCleared() {
        HomeArtStore store = store();
        store.save("", art());

        assertTrue(store.save("", Map.of()).isRight());
        assertTrue(store.load().isEmpty());
    }

    @Test
    void aWriteLeavesNoTemporaryFileBehind() throws Exception {
        store().save("2026-12-02T09:00:00Z", art());

        try (var files = Files.list(temp)) {
            assertTrue(files.noneMatch(path -> path.getFileName().toString().endsWith(".tmp")));
        }
    }
}
