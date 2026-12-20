package vangogh.account;

/**
 * The signup that has been mailed a code but not yet confirmed. It lives in
 * memory only, so a relaunch during signup loses it and the gate starts the
 * form again; no password hash reaches storage before the code is redeemed.
 *
 * <p>{@code issuedAt} is the epoch second of the newest send, so the resend
 * cooldown measures from the last mail rather than the first request.
 */
public record PendingSignup(String email, String name, String passwordHash,
                            String username, long issuedAt) {

    /**
     * Redacts the hash: a record's generated {@code toString} would otherwise
     * put a credential into any log line that prints the pending signup.
     */
    @Override
    public String toString() {
        return "PendingSignup[email=" + email + ", name=" + name
                + ", username=" + username
                + ", passwordHash=<redacted>, issuedAt=" + issuedAt + "]";
    }
}
