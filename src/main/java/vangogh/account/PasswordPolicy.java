package vangogh.account;

import io.vavr.control.Either;
import vangogh.error.FetchError;

/**
 * The NIST-style password policy: a length floor and ceiling, and a check
 * against the bundled breach list. There are deliberately no composition
 * rules and no trimming — the password is hashed exactly as typed.
 */
public final class PasswordPolicy {

    /** Shortest accepted password, in characters. */
    static final int MIN_LENGTH = 8;
    /** Longest accepted password, in characters. */
    static final int MAX_LENGTH = 128;

    private final BreachList breaches;

    public PasswordPolicy() {
        this.breaches = BreachList.bundled();
    }

    /** The password unchanged when it is acceptable, otherwise the reason it is not. */
    public Either<FetchError, String> check(String password) {
        if (password == null || password.length() < MIN_LENGTH) {
            return Either.left(new FetchError.Auth(
                    "password.tooShort", FetchError.Auth.Reason.WEAK_PASSWORD));
        }
        if (password.length() > MAX_LENGTH) {
            return Either.left(new FetchError.Auth(
                    "password.tooLong", FetchError.Auth.Reason.WEAK_PASSWORD));
        }
        if (breaches.contains(password)) {
            return Either.left(new FetchError.Auth(
                    "password.tooCommon", FetchError.Auth.Reason.WEAK_PASSWORD));
        }
        return Either.right(password);
    }
}
