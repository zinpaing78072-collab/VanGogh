package vangogh.controller;

/**
 * One answer for the account gate, whatever the command was.
 *
 * <p>{@code status} is {@code ok} (signed in or confirmed), {@code code-sent}
 * (a signup or resend mail went out), {@code pending} (the drain has nothing
 * yet), {@code error}, {@code signup} (unclaimed first run) or
 * {@code signed-out} (claimed, no session).
 *
 * <p>The record is the whole account bridge surface, so it deliberately has no
 * password, password hash or mail-key field; {@code toString} is safe to log.
 */
public record AccountReply(String status, String error, AccountView account, String notice) {

    /** The page-facing user shape. No secret is part of it. */
    public record AccountView(long id, String name, String email, long createdAt,
                              String username, String photo, String banner) {
    }
}
