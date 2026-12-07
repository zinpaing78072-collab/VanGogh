package vangogh.storage.model;

/**
 * The stored credential pair for a claimed account: the normalised email and the
 * encoded password hash. A plaintext password never reaches this record.
 */
public record Credentials(long id, String email, String passwordHash) {
}
