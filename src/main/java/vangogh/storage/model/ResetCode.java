package vangogh.storage.model;

/**
 * One stored password-reset code. {@code codeHash} is the only form of the code
 * ever persisted; {@code consumedAt} is null while the row is live and the epoch
 * second it was spent otherwise.
 */
public record ResetCode(long id, long userId, String codeHash,
                        long createdAt, long expiresAt, int attempts, Long consumedAt) {
}
