package vangogh.account;

import io.vavr.control.Either;
import vangogh.error.FetchError;

/**
 * Delivers one plain-text email. The signup flow depends on this seam, not on
 * Resend, so tests and later providers do not need a live key.
 *
 * <p>The result is {@code Boolean} because vavr 1.0.1 has no {@code Unit}: a
 * {@code Right(true)} is the only success there is.
 */
public interface EmailSender {

    /** Sends {@code body} as plain text; every expected failure is a {@code Left}. */
    Either<FetchError, Boolean> send(String to, String subject, String body);
}
