package vangogh.storage.model;

/**
 * The stored credential pair for a claimed account: the normalised email and the
 * encoded password hash. A plaintext password never reaches this record.
 */
public record Credentials(long id, String email, String passwordHash) {

    /**
     * Redacts the hash: a record's generated {@code toString} would otherwise
     * put a credential into any log line that prints the record.
     */
    @Override
    public String toString() {
        return "Credentials[id=" + id + ", email=" + email + ", passwordHash=<redacted>]";
    }
}
