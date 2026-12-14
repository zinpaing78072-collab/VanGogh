package vangogh.controller;

import build.krema.core.util.Json;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.searches.SavedSearch;
import vangogh.searches.SavedSearchStore;

import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * My Searches IPC. Names are unique, and a duplicate is a question the page
 * answers: this test drives both answers and checks nothing is written until
 * one of them arrives.
 */
class SavedSearchControllerTest {

    @TempDir
    Path temp;

    private static final ObjectMapper MAPPER = Json.mapper();

    private SavedSearchStore store() {
        return new SavedSearchStore(temp.resolve("searches.json"));
    }

    private SavedSearchController controller(SavedSearchStore store) {
        return new SavedSearchController(store, () -> "generated-id");
    }

    private static JsonNode shelves(String movieTitle) throws Exception {
        return MAPPER.readTree("""
                {
                  "movie": [{"id": 1, "title": "%s"}],
                  "music": [],
                  "book":  [],
                  "game":  []
                }
                """.formatted(movieTitle));
    }

    private static JsonNode moviesOnly(String movieTitle) throws Exception {
        return MAPPER.readTree("""
                {"movie": [{"id": 1, "title": "%s"}]}
                """.formatted(movieTitle));
    }

    private static SavedSearchController.Draft draft(String id, String name, JsonNode shelves) {
        return new SavedSearchController.Draft(
                id, name, "rainy night", "home", "search", shelves,
                Map.of("movie:1", "data:image/jpeg;base64,abc"), false);
    }

    @Test
    void aNewEntryIsStoredWithAnIdentityAndTimestamp() throws Exception {
        SavedSearchStore store = store();
        SavedSearchController controller = controller(store);

        SavedSearchController.Reply reply =
                controller.saveSavedSearch(draft(null, "tokyo, after rain", shelves("Inception")));

        assertEquals("ok", reply.status());
        assertEquals(1, reply.entries().size());
        SavedSearch saved = reply.entries().get(0);
        assertEquals("generated-id", saved.id());
        assertFalse(saved.savedAt().isBlank());
        assertEquals(1, store.load().size());
        assertEquals("Inception", store.load().get(0).shelves().path("movie").get(0).path("title").asText());
    }

    @Test
    void aTakenNameAnswersDuplicateAndWritesNothing() throws Exception {
        SavedSearchStore store = store();
        SavedSearchController controller = controller(store);
        controller.saveSavedSearch(draft(null, "rainy night", shelves("Inception")));

        SavedSearchController.Reply reply =
                controller.saveSavedSearch(draft(null, "  RAINY NIGHT ", shelves("Interstellar")));

        assertEquals("duplicate", reply.status());
        assertEquals(1, reply.entries().size());
        assertEquals("Inception", store.load().get(0).shelves().path("movie").get(0).path("title").asText());
    }

    @Test
    void replaceSwapsTheShelvesAndKeepsTheIdentity() throws Exception {
        SavedSearchStore store = store();
        SavedSearchController controller = controller(store);
        SavedSearch first = controller.saveSavedSearch(
                draft(null, "rainy night", shelves("Inception"))).entries().get(0);

        SavedSearchController.Draft replace = new SavedSearchController.Draft(
                null, "rainy night", "rainy night", "home", "search", shelves("Interstellar"),
                Map.of("movie:1", "data:image/jpeg;base64,new"), true);
        SavedSearchController.Reply reply = controller.saveSavedSearch(replace);

        assertEquals("ok", reply.status());
        assertEquals(1, store.load().size());
        SavedSearch saved = store.load().get(0);
        assertEquals(first.id(), saved.id());
        assertEquals(first.savedAt(), saved.savedAt());
        assertEquals("Interstellar", saved.shelves().path("movie").get(0).path("title").asText());
        assertEquals("data:image/jpeg;base64,new", saved.art().get("movie:1"));
    }

    @Test
    void updatingByIdRewritesTheResultsInPlace() throws Exception {
        SavedSearchStore store = store();
        SavedSearchController controller = controller(store);
        SavedSearch first = controller.saveSavedSearch(
                draft(null, "rainy night", shelves("Inception"))).entries().get(0);

        SavedSearchController.Reply reply = controller.saveSavedSearch(
                draft(first.id(), "rainy night", shelves("Interstellar")));

        assertEquals("ok", reply.status());
        assertEquals(1, store.load().size());
        assertEquals(first.id(), store.load().get(0).id());
        assertEquals("Interstellar", store.load().get(0).shelves().path("movie").get(0).path("title").asText());
    }

    @Test
    void aTabEntryKeepsOnlyItsShelf() throws Exception {
        SavedSearchStore store = store();
        SavedSearchController controller = controller(store);

        SavedSearchController.Draft tab = new SavedSearchController.Draft(
                null, "movies only", "heat", "movie", "search", moviesOnly("Heat"),
                Map.of(), false);
        SavedSearchController.Reply reply = controller.saveSavedSearch(tab);

        assertEquals("ok", reply.status());
        assertEquals(1, store.load().get(0).shelves().size());
        assertTrue(store.load().get(0).shelves().path("music").isMissingNode());
    }

    @Test
    void aBlankNameIsRefused() throws Exception {
        SavedSearchStore store = store();
        SavedSearchController.Reply reply =
                controller(store).saveSavedSearch(draft(null, "   ", shelves("Inception")));

        assertEquals("error", reply.status());
        assertTrue(store.load().isEmpty());
    }

    @Test
    void anEntryWithoutItsShelfIsRefused() throws Exception {
        SavedSearchStore store = store();
        JsonNode wrongForm = MAPPER.readTree("""
                {"movie": []}
                """);
        SavedSearchController.Draft bad = new SavedSearchController.Draft(
                null, "broken", "", "music", "search", wrongForm, Map.of(), false);

        SavedSearchController.Reply reply = controller(store).saveSavedSearch(bad);

        assertEquals("error", reply.status());
        assertTrue(store.load().isEmpty());
    }

    @Test
    void loadReturnsStoredEntries() throws Exception {
        SavedSearchStore store = store();
        SavedSearchController controller = controller(store);
        controller.saveSavedSearch(draft(null, "rainy night", shelves("Inception")));

        List<SavedSearch> entries = controller.loadSavedSearches().entries();

        assertEquals(1, entries.size());
        assertEquals("rainy night", entries.get(0).name());
    }
}
