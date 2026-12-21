package vangogh.storage.model;

/**
 * The one logged-in row. It exists only while a session is open, so carrying it
 * is the same as being signed in. {@code remember} says whether the launch
 * after this one may read the row back or must ask for the password again.
 */
public record SessionRow(long userId, long createdAt, boolean remember) {

    /** A remembered session, the pre-remember-me behaviour. */
    public SessionRow(long userId, long createdAt) {
        this(userId, createdAt, true);
    }
}
