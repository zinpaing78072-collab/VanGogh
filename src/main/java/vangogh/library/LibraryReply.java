package vangogh.library;

import java.util.List;

/**
 * The reply every My Lists command hands the page. Reads and writes are small
 * local SQLite operations, so they are synchronous (the Windows Krema rule);
 * only artwork streams through the {@code pollLibraryArt} drain.
 */
public record LibraryReply(String status, String error, List<LibraryItem> items) {

    public static LibraryReply ok(List<LibraryItem> items) {
        return new LibraryReply("ok", null, items);
    }

    public static LibraryReply error(String message) {
        return new LibraryReply("error", message, List.of());
    }
}
