package vangogh.storage.model;

/**
 * The single local identity row. {@code email} is null until the row is claimed
 * by a sign-up; {@code createdAt} is epoch seconds.
 */
public record User(long id, String name, String email, long createdAt) {
}
