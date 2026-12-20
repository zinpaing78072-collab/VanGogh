package vangogh.storage.model;

/**
 * The single local identity row. {@code email} is null until the row is claimed
 * by a sign-up; {@code createdAt} is epoch seconds. {@code username} is a valid
 * handle once claimed, and {@code photo}/{@code banner} hold the stored data
 * URIs (or null for the placeholder/theme band).
 */
public record User(long id, String name, String email, long createdAt,
                   String username, String photo, String banner) {
}
