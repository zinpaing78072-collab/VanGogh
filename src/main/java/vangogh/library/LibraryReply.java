package vangogh.library;

import java.util.List;

/**
 * The reply every My Lists / Favorites command hands the page. Reads and writes
 * are small local SQLite operations, so they are synchronous (the Windows Krema
 * rule); only artwork streams through the {@code pollLibraryArt} drain.
 *
 * <p>Collections ride along on every reply: the lanes screen needs both lists at
 * once, and a write that changes memberships has already changed both.
 */
public record LibraryReply(String status, String error, List<LibraryItem> items,
                           List<vangogh.storage.model.Collection> collections) {

    public static LibraryReply ok(LibrarySnapshot snapshot) {
        return new LibraryReply("ok", null, snapshot.items(), snapshot.collections());
    }

    public static LibraryReply error(String message) {
        return new LibraryReply("error", message, List.of(), List.of());
    }
}
