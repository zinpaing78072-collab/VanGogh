package vangogh.controller;

import build.krema.core.KremaCommand;
import com.fasterxml.jackson.databind.JsonNode;
import vangogh.error.FetchError;
import vangogh.searches.SavedSearch;
import vangogh.searches.SavedSearchStore;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

/**
 * My Searches IPC: the saved result sets, kept in {@code searches.json}.
 *
 * <p>Every command is synchronous on the UI thread, because each one touches
 * only a local file. Saving never runs a query — the page freezes the cards and
 * artwork it is already showing — so there is no generation or drain here, only
 * the list.
 *
 * <p>Names are unique. A save whose name is already taken answers
 * {@code duplicate} and writes nothing: the page then chooses between replacing
 * the existing entry and renaming the new one. This is one list, not one record,
 * so every reply carries the whole list the way {@code LibraryReply} does.
 */
public class SavedSearchController {

    private final SavedSearchStore store;
    private final Supplier<String> ids;

    public record Reply(String status, String error, List<SavedSearch> entries) {

        static Reply ok(List<SavedSearch> entries) {
            return new Reply("ok", null, List.copyOf(entries));
        }

        static Reply problem(String status, String error, List<SavedSearch> entries) {
            return new Reply(status, error, List.copyOf(entries));
        }
    }

    /**
     * What the page sends. {@code id} is null for a new entry; {@code replace}
     * is the duplicate dialog's Replace answer.
     */
    public record Draft(
            String id,
            String name,
            String query,
            String scope,
            String kind,
            JsonNode shelves,
            Map<String, String> art,
            boolean replace) {}

    public SavedSearchController() {
        this(new SavedSearchStore(), () -> UUID.randomUUID().toString());
    }

    /** Package-private seam: tests use a temp file and a predictable id. */
    SavedSearchController(SavedSearchStore store, Supplier<String> ids) {
        this.store = store;
        this.ids = ids;
    }

    @KremaCommand
    public Reply loadSavedSearches() {
        return Reply.ok(store.load());
    }

    @KremaCommand
    public Reply saveSavedSearch(Draft draft) {
        List<SavedSearch> entries = new ArrayList<>(store.load());
        if (draft == null) {
            return Reply.problem("error", "Missing search.", entries);
        }

        String name = draft.name() == null ? "" : draft.name().trim();
        if (name.isEmpty()) {
            return Reply.problem("error", "Give this search a name.", entries);
        }

        String id = draft.id() == null ? "" : draft.id().trim();
        int byId = indexOfId(entries, id);
        int byName = indexOfName(entries, name, byId);

        // A new name that already exists is a question, not a write: the page
        // offers Replace or Rename and comes back with an answer.
        if (byId < 0 && byName >= 0 && !draft.replace()) {
            return Reply.problem("duplicate", null, entries);
        }

        int target = byId >= 0 ? byId : draft.replace() ? byName : -1;
        String now = Instant.now().toString();

        SavedSearch saved;
        if (target >= 0) {
            SavedSearch old = entries.get(target);
            // Replacing keeps the entry's identity and the day it was saved;
            // only the result set moves.
            saved = new SavedSearch(old.id(), name, draft.query(), draft.scope(),
                    draft.kind(), old.savedAt(), draft.shelves(), draft.art());
            if (!saved.usable()) {
                return Reply.problem("error", "This search has no shelves to save.", entries);
            }
            entries.set(target, saved);
        } else {
            saved = new SavedSearch(id.isEmpty() ? ids.get() : id, name, draft.query(),
                    draft.scope(), draft.kind(), now, draft.shelves(), draft.art());
            if (!saved.usable()) {
                return Reply.problem("error", "This search has no shelves to save.", entries);
            }
            entries.add(saved);
        }

        return store.save(entries).fold(
                error -> Reply.problem("error", FetchError.uiMessage(error), entries),
                Reply::ok);
    }

    private static int indexOfId(List<SavedSearch> entries, String id) {
        if (id.isEmpty()) {
            return -1;
        }
        for (int i = 0; i < entries.size(); i += 1) {
            if (entries.get(i).id().equals(id)) {
                return i;
            }
        }
        return -1;
    }

    private static int indexOfName(List<SavedSearch> entries, String name, int except) {
        String key = name.trim().toLowerCase(java.util.Locale.ROOT);
        for (int i = 0; i < entries.size(); i += 1) {
            if (i != except && entries.get(i).normalizedName().equals(key)) {
                return i;
            }
        }
        return -1;
    }
}
