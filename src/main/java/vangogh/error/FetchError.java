package vangogh.error;

/**
 * The one error vocabulary for every effect-full operation in Van Gogh
 * (fetch, parse, build — movies, games, and the later music/book/LLM slices).
 *
 * <p>Expected failures are values in the result type
 * ({@code Either<FetchError, T>} / {@code Validation<Seq<FetchError>, T>}) instead of
 * invented {@code RuntimeException}s. {@link #uiMessage} is the single place that
 * renders an error for humans; the Java 25 exhaustive switch makes adding a new
 * content form a compile-time checklist.
 */
public sealed interface FetchError {

    /** The underlying cause, when the error came from an exception. Null otherwise. */
    default Throwable cause() {
        return null;
    }

    /** Renders an error for humans — the only place that translates to UI text. */
    static String uiMessage(FetchError error) {
        return switch (error) {
            case Transport t -> t.op() + " failed: " + t.cause().getMessage();
            case HttpStatus h -> h.api() + " failed: HTTP " + h.status() + excerpt(h.bodyExcerpt());
            case Payload p -> p.api() + " payload unreadable (" + p.where() + ")";
            case BadInput b -> b.field() + ": " + b.reason();
            case Storage s -> s.op() + " failed: " + s.cause().getMessage();
            case Auth a -> switch (a.reason()) {
                case INVALID_CREDENTIALS -> "email or password is incorrect";
                case CODE_INVALID -> "that code is wrong or has expired";
                case TOO_MANY_ATTEMPTS -> "too many attempts — request a new code";
                case EMAIL_NOT_CONFIGURED -> "email is not configured; see docs/account.md";
                case EMAIL_TAKEN -> "that email already has an account";
                case WEAK_PASSWORD -> weakPasswordMessage(a.op());
                case NOT_LOGGED_IN -> "you are not signed in";
            };
        };
    }

    /** A weak-password error that somehow lost its op still renders something usable. */
    private static String weakPasswordMessage(String op) {
        return switch (op == null ? "" : op) {
            case "password.tooCommon" -> "that password is too common";
            case "password.tooLong" -> "choose a shorter password";
            default -> "choose a longer password";
        };
    }

    /**
     * The error body, prefixed for display. A blocked upstream often answers
     * with a full HTML challenge page, so markup is shown as a marker rather
     * than dumped — it used to fill the card grid with a wall of tags.
     */
    private static String excerpt(String body) {
        if (body == null || body.isBlank()) {
            return "";
        }
        String text = body.strip();
        return " " + (text.startsWith("<") ? "(HTML response)" : text);
    }

    /** The network call itself blew up (connection refused, DNS, timeout). */
    record Transport(String op, Throwable cause) implements FetchError {}

    /** The API answered, but with a non-2xx status — an expected outcome, not an exception. */
    record HttpStatus(String api, int status, String bodyExcerpt) implements FetchError {}

    /** The API answered 2xx, but the body is not the shape we can read. */
    record Payload(String api, String where, Throwable cause) implements FetchError {}

    /** A caller-side argument is missing or malformed (e.g. an IPC command's args). */
    record BadInput(String field, String reason) implements FetchError {}

    /** The local SQLite operation failed (open, constraint, or query). */
    record Storage(String op, Throwable cause) implements FetchError {}

    /** An account-auth failure with a closed reason set, so the UI cannot invent wording. */
    record Auth(String op, Reason reason) implements FetchError {
        /** The closed set of auth failures. */
        public enum Reason {
            INVALID_CREDENTIALS, CODE_INVALID, TOO_MANY_ATTEMPTS,
            EMAIL_NOT_CONFIGURED, EMAIL_TAKEN, WEAK_PASSWORD, NOT_LOGGED_IN
        }
    }
}
