package vangogh.searches;

import com.fasterxml.jackson.databind.JsonNode;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * One saved search: the result set a query produced, frozen.
 *
 * <p>{@code shelves} is the page's own card JSON (one array per form), exactly
 * like {@code HomeSet.rows}. A Home search keeps all four shelves; a form-tab
 * search keeps only the shelf that tab produced. {@code art} holds the fetched
 * images, keyed {@code form:sourceId}, so opening the entry paints with no
 * network call.
 *
 * <p>{@code scope} records where the query ran ("home" or a form) and
 * {@code kind} records whether it was a typed search, a trending load or an AI
 * recommendation — both are needed to re-run it later.
 */
public record SavedSearch(
        String id,
        String name,
        String query,
        String scope,
        String kind,
        String savedAt,
        JsonNode shelves,
        Map<String, String> art) {

    public static final int VERSION = 1;

    public static final List<String> FORMS = List.of("movie", "music", "book", "game");

    public static final List<String> SCOPES =
            List.of("home", "movie", "music", "book", "game");

    /** A card poster is ~40 KB; anything past this is not one. */
    static final int MAX_URI_CHARS = 1_000_000;

    public SavedSearch {
        id = clean(id);
        name = clean(name);
        query = query == null ? "" : query;
        scope = clean(scope).toLowerCase(Locale.ROOT);
        kind = clean(kind).isEmpty() ? "search" : clean(kind).toLowerCase(Locale.ROOT);
        savedAt = savedAt == null ? "" : savedAt;
        art = sanitizeArt(art);
    }

    private static String clean(String value) {
        return value == null ? "" : value.trim();
    }

    /** A row is usable only when it has an identity, a name and every shelf it claims. */
    public boolean usable() {
        return !id.isBlank()
                && !name.isBlank()
                && SCOPES.contains(scope)
                && shelves != null
                && hasShelf();
    }

    /**
     * A Home entry needs all four arrays; a tab entry needs its own shelf. An
     * empty array is a real answer ("this query found nothing here") and is
     * accepted, so a saved set never invents a shelf it did not produce.
     */
    private boolean hasShelf() {
        if ("home".equals(scope)) {
            return FORMS.stream().allMatch(form -> shelves.path(form).isArray());
        }
        return shelves.path(scope).isArray();
    }

    /** The name used for the uniqueness check: trimmed, case-insensitive. */
    public String normalizedName() {
        return name.toLowerCase(Locale.ROOT);
    }

    /**
     * Keep only entries the page can paint: a {@code form:id} key and a data
     * URI small enough to be a card image. A bad entry is dropped, never fatal.
     */
    static Map<String, String> sanitizeArt(Map<String, String> art) {
        if (art == null || art.isEmpty()) {
            return Map.of();
        }
        Map<String, String> usable = new LinkedHashMap<>();
        art.forEach((key, uri) -> {
            if (isKey(key) && isImage(uri)) {
                usable.put(key, uri);
            }
        });
        return Map.copyOf(usable);
    }

    static boolean isKey(String key) {
        if (key == null) {
            return false;
        }
        int colon = key.indexOf(':');
        return colon > 0
                && colon < key.length() - 1
                && FORMS.contains(key.substring(0, colon));
    }

    static boolean isImage(String uri) {
        return uri != null
                && uri.startsWith("data:image/")
                && uri.length() <= MAX_URI_CHARS;
    }
}
