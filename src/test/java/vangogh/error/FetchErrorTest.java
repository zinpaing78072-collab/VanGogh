package vangogh.error;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class FetchErrorTest {

    @Test
    void uiMessageForTransport() {
        assertEquals("TMDB trending failed: connection refused",
                FetchError.uiMessage(new FetchError.Transport("TMDB trending",
                        new java.io.IOException("connection refused"))));
    }

    @Test
    void uiMessageForHttpStatusMatchesLegacyFormat() {
        assertEquals("TMDB trending failed: HTTP 500 boom",
                FetchError.uiMessage(new FetchError.HttpStatus("TMDB trending", 500, "boom")));
    }

    /**
     * A blocked upstream answers with a whole HTML page; the card grid must not
     * be handed that markup as the error text.
     */
    @Test
    void uiMessageShowsAnHtmlErrorBodyAsHtmlResponse() {
        assertEquals("Music chart failed: HTTP 403 (HTML response)",
                FetchError.uiMessage(new FetchError.HttpStatus(
                        "Music chart", 403, "\n<!DOCTYPE html>\n<html><title>Genius</title>")));
    }

    @Test
    void uiMessageForPayload() {
        assertEquals("TheGamesDB payload unreadable (payload shape)",
                FetchError.uiMessage(new FetchError.Payload("TheGamesDB", "payload shape", null)));
    }

    @Test
    void uiMessageForBadInput() {
        assertEquals("kind: missing",
                FetchError.uiMessage(new FetchError.BadInput("kind", "missing")));
    }

    @Test
    void uiMessageForAuthInvalidCredentials() {
        assertEquals("email or password is incorrect",
                FetchError.uiMessage(new FetchError.Auth("signIn",
                        FetchError.Auth.Reason.INVALID_CREDENTIALS)));
    }

    @Test
    void uiMessageForAuthCodeInvalid() {
        assertEquals("that code is wrong or has expired",
                FetchError.uiMessage(new FetchError.Auth("verifyEmail",
                        FetchError.Auth.Reason.CODE_INVALID)));
    }

    @Test
    void uiMessageForAuthTooManyAttempts() {
        assertEquals("too many attempts — request a new code",
                FetchError.uiMessage(new FetchError.Auth("resendSignUpCode",
                        FetchError.Auth.Reason.TOO_MANY_ATTEMPTS)));
    }

    @Test
    void uiMessageForAuthEmailNotConfigured() {
        assertEquals("email is not configured; see docs/account.md",
                FetchError.uiMessage(new FetchError.Auth("requestReset",
                        FetchError.Auth.Reason.EMAIL_NOT_CONFIGURED)));
    }

    @Test
    void uiMessageForAuthEmailTaken() {
        assertEquals("that email already has an account",
                FetchError.uiMessage(new FetchError.Auth("signUp",
                        FetchError.Auth.Reason.EMAIL_TAKEN)));
    }

    @Test
    void uiMessageForAuthWeakPasswordTooCommon() {
        assertEquals("that password is too common",
                FetchError.uiMessage(new FetchError.Auth("password.tooCommon",
                        FetchError.Auth.Reason.WEAK_PASSWORD)));
    }

    @Test
    void uiMessageForAuthWeakPasswordTooLong() {
        assertEquals("choose a shorter password",
                FetchError.uiMessage(new FetchError.Auth("password.tooLong",
                        FetchError.Auth.Reason.WEAK_PASSWORD)));
    }

    @Test
    void uiMessageForAuthWeakPasswordOtherwise() {
        assertEquals("choose a longer password",
                FetchError.uiMessage(new FetchError.Auth("requestSignUp",
                        FetchError.Auth.Reason.WEAK_PASSWORD)));
    }

    @Test
    void uiMessageForAuthNotLoggedIn() {
        assertEquals("you are not signed in",
                FetchError.uiMessage(new FetchError.Auth("loadAccount",
                        FetchError.Auth.Reason.NOT_LOGGED_IN)));
    }

    @Test
    void authIsAFetchErrorAndKeepsItsOp() {
        FetchError error = new FetchError.Auth("signUp", FetchError.Auth.Reason.EMAIL_TAKEN);
        FetchError.Auth auth = assertInstanceOf(FetchError.Auth.class, error);
        assertEquals("signUp", auth.op());
    }
}
