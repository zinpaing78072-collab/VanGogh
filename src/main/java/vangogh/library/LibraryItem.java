package vangogh.library;

/**
 * One saved item in My Lists, shaped like the four resolved content records but
 * flattened for storage: the queue needs identity, a poster, a creator line and
 * the list/status fields, not the whole detail payload.
 *
 * <p>{@code id} is the source's own key (TMDB id, Genius song id, Open Library
 * work key, TheGamesDB id), so a row can open its detail view without a second
 * lookup. {@code form} is one of {@code movie}, {@code music}, {@code book},
 * {@code game}. The list membership is a join table in SQLite; this record
 * carries the two flags the page paints.
 */
public record LibraryItem(
        String id,
        String form,
        String title,
        String creator,
        int year,
        String meta,
        String rating,
        String artUrl,
        String overview,
        boolean watchlist,
        boolean favorite,
        String status,
        int progress,
        String note,
        String savedAt,
        java.util.List<Long> collectionIds,
        long savedId) {

    public static final String WANT = "want";
    public static final String PROGRESS = "progress";
    public static final String DONE = "done";

    /** The pre-collections shape: nothing filed yet. */
    public LibraryItem(
            String id, String form, String title, String creator, int year, String meta,
            String rating, String artUrl, String overview, boolean watchlist, boolean favorite,
            String status, int progress, String note, String savedAt) {
        this(id, form, title, creator, year, meta, rating, artUrl, overview, watchlist, favorite,
                status, progress, note, savedAt, java.util.List.of(), 0L);
    }

    /** The shape before the saved-row id was exposed: callers cannot name it yet. */
    public LibraryItem(
            String id, String form, String title, String creator, int year, String meta,
            String rating, String artUrl, String overview, boolean watchlist, boolean favorite,
            String status, int progress, String note, String savedAt,
            java.util.List<Long> collectionIds) {
        this(id, form, title, creator, year, meta, rating, artUrl, overview, watchlist, favorite,
                status, progress, note, savedAt, collectionIds, 0L);
    }

    public LibraryItem {
        id = id == null ? "" : id.trim();
        form = normalizeForm(form);
        title = title == null || title.isBlank() ? "Untitled" : title.trim();
        creator = creator == null ? "" : creator.trim();
        meta = meta == null ? "" : meta.trim();
        rating = rating == null ? "" : rating.trim();
        artUrl = artUrl == null ? "" : artUrl.trim();
        overview = overview == null ? "" : overview.trim();
        status = normalizeStatus(status);
        progress = Math.max(0, Math.min(100, progress));
        note = note == null ? "" : note.trim();
        savedAt = savedAt == null ? "" : savedAt.trim();
        collectionIds = collectionIds == null
                ? java.util.List.of()
                : java.util.List.copyOf(collectionIds);
    }

    /** Stable storage key: ids only collide across forms, never within one. */
    public static String key(String form, String id) {
        return normalizeForm(form) + ":" + (id == null ? "" : id.trim());
    }

    public String key() {
        return key(form, id);
    }

    /** The queue's advance action: want → progress → done → want. */
    public String nextStatus() {
        return switch (status) {
            case PROGRESS -> DONE;
            case DONE -> WANT;
            default -> PROGRESS;
        };
    }

    private static String normalizeForm(String form) {
        String value = form == null ? "" : form.trim().toLowerCase();
        return switch (value) {
            case "movie", "music", "book", "game" -> value;
            default -> "movie";
        };
    }

    private static String normalizeStatus(String status) {
        String value = status == null ? "" : status.trim().toLowerCase();
        return switch (value) {
            case PROGRESS, DONE -> value;
            default -> WANT;
        };
    }
}
