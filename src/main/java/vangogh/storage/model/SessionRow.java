package vangogh.storage.model;

/**
 * The one logged-in row. It exists only while a session is open, so carrying it
 * is the same as being signed in.
 */
public record SessionRow(long userId, long createdAt) {
}
