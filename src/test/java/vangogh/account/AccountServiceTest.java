package vangogh.account;

import com.password4j.Argon2Function;
import com.password4j.Password;
import com.password4j.types.Argon2;
import io.vavr.control.Either;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.error.FetchError;
import vangogh.storage.Database;
import vangogh.storage.PasswordResetRepository;
import vangogh.storage.SessionRepository;
import vangogh.storage.UserRepository;
import vangogh.storage.model.ResetCode;
import vangogh.storage.model.User;

import java.io.IOException;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The signup half of the account flow, against a real temp database, a fake
 * sender that records what was mailed, and a clock the test moves by hand.
 */
class AccountServiceTest {

    private static final long NOW = 1_700_000_000L;
    private static final String EMAIL = "ada@example.com";
    private static final String NAME = "Ada Lovelace";
    private static final String PASSWORD = "kq7mz2vx9";

    private static final Pattern SIX_DIGITS = Pattern.compile("\\b\\d{6}\\b");
    private static final String WRONG_CODE = "000000";

    @TempDir
    Path temp;

    private Database database;
    private UserRepository users;
    private PasswordResetRepository codes;
    private SessionRepository sessions;
    private PasswordHasher hasher;
    private MutableClock clock;
    private RecordingEmailSender mail;
    private AccountService service;

    @BeforeEach
    void setUp() {
        database = Database.open(temp.resolve("vangogh.db"));
        users = new UserRepository(database);
        codes = new PasswordResetRepository(database);
        sessions = new SessionRepository(database);
        hasher = new PasswordHasher();
        clock = new MutableClock(NOW);
        mail = new RecordingEmailSender();
        service = new AccountService(users, codes, sessions, hasher,
                new PasswordPolicy(), mail, clock);
    }

    @AfterEach
    void tearDown() {
        database.close();
    }

    @Test
    void confirmingTheMailedCodeClaimsTheRowAndOpensTheSession() {
        assertTrue(service.requestSignUp(" Ada@Example.COM ", " Ada Lovelace ", PASSWORD).get());

        assertEquals(1, mail.sent().size(), "one mail is sent");
        Sent sent = mail.sent().getFirst();
        assertEquals(EMAIL, sent.to(), "the address is trimmed and lowercased");
        assertFalse(sent.subject().isBlank(), "the mail has a subject");
        String code = sixDigits(sent.body());

        var user = service.confirmSignUp(code).get();

        assertEquals(EMAIL, user.email());
        assertEquals(NAME, user.name(), "the name is trimmed");
        assertEquals("ada.lovelace", user.username(), "signup derives a valid handle");
        assertNull(user.photo());
        assertNull(user.banner());
        assertEquals("ada.lovelace", users.local().get().username());
        String stored = users.credentials(EMAIL).get().get().passwordHash();
        assertNotEquals(PASSWORD, stored, "the raw password is never stored");
        assertTrue(hasher.verify(PASSWORD, stored), "the stored hash verifies");
        assertEquals(user.id(), sessions.read().get().get().userId(), "the session is open");
        assertBadInput("signup", service.resendSignUpCode(),
                "confirming clears the pending signup");
    }

    @Test
    void aWrongCodeIsRejectedAndCountsAnAttempt() {
        requestAndMailedCode();

        FetchError.Auth error = authError(service.confirmSignUp(WRONG_CODE));

        assertEquals(FetchError.Auth.Reason.CODE_INVALID, error.reason());
        assertEquals(1, liveCode().attempts(), "the failed guess is recorded");
        assertNull(liveCode().consumedAt(), "a failed guess leaves the code live");
    }

    @Test
    void theFifthWrongAttemptLocksTheCode() {
        String code = requestAndMailedCode();

        for (int attempt = 1; attempt < OtpCode.MAX_ATTEMPTS; attempt++) {
            assertEquals(FetchError.Auth.Reason.CODE_INVALID,
                    authError(service.confirmSignUp(WRONG_CODE)).reason(),
                    "attempt " + attempt + " is still merely wrong");
        }
        assertEquals(FetchError.Auth.Reason.TOO_MANY_ATTEMPTS,
                authError(service.confirmSignUp(WRONG_CODE)).reason(),
                "the fifth wrong attempt is too many");
        assertEquals(OtpCode.MAX_ATTEMPTS, liveCode().attempts());
        assertEquals(FetchError.Auth.Reason.TOO_MANY_ATTEMPTS,
                authError(service.confirmSignUp(code)).reason(),
                "the right code no longer works");
    }

    @Test
    void anExpiredCodeIsInvalid() {
        String code = requestAndMailedCode();
        clock.set(NOW + OtpCode.TTL_SECONDS + 1);

        assertEquals(FetchError.Auth.Reason.CODE_INVALID,
                authError(service.confirmSignUp(code)).reason());
        assertEquals(0, liveCode().attempts(), "expiry is not a wrong guess");
    }

    @Test
    void resendIsCooldownLimitedThenSupersedesTheFirstCode() {
        String first = requestAndMailedCode();

        assertBadInput("resend", service.resendSignUpCode());
        assertEquals(1, mail.sent().size(), "nothing is mailed inside the cooldown");

        clock.set(NOW + OtpCode.RESEND_COOLDOWN_SECONDS);
        assertTrue(service.resendSignUpCode().get());
        assertEquals(2, mail.sent().size());
        String second = sixDigits(mail.sent().getLast().body());

        assertBadInput("resend", service.resendSignUpCode(),
                "the refreshed issue time restarts the cooldown");
        assertEquals(FetchError.Auth.Reason.CODE_INVALID,
                authError(service.confirmSignUp(first)).reason(),
                "the superseded code is dead");
        assertTrue(service.confirmSignUp(second).isRight(), "the new code works");
    }

    @Test
    void fiveSendsInAnHourMakeTheSixthTooManyAttempts() {
        for (int send = 1; send <= OtpCode.SEND_CAP_PER_HOUR; send++) {
            assertTrue(service.requestSignUp(EMAIL, NAME, PASSWORD).isRight(),
                    "send " + send + " is allowed");
        }

        assertEquals(FetchError.Auth.Reason.TOO_MANY_ATTEMPTS,
                authError(service.requestSignUp(EMAIL, NAME, PASSWORD)).reason());
        assertEquals(OtpCode.SEND_CAP_PER_HOUR, mail.sent().size(), "the sixth mail is never sent");
    }

    @Test
    void theHourlyCapAlsoStopsAResend() {
        for (int send = 1; send <= OtpCode.SEND_CAP_PER_HOUR; send++) {
            assertTrue(service.requestSignUp(EMAIL, NAME, PASSWORD).isRight());
        }
        clock.set(NOW + OtpCode.RESEND_COOLDOWN_SECONDS);

        assertEquals(FetchError.Auth.Reason.TOO_MANY_ATTEMPTS,
                authError(service.resendSignUpCode()).reason());
        assertEquals(OtpCode.SEND_CAP_PER_HOUR, mail.sent().size());
    }

    @Test
    void aMailFailureLeavesNoClaimedRowAndNoLiveCode() {
        FetchError failure = new FetchError.Transport("mail send", new IOException("down"));
        mail.failWith(failure);

        assertEquals(failure, service.requestSignUp(EMAIL, NAME, PASSWORD).getLeft());

        assertNull(users.local().get().email(), "the row stays unclaimed");
        assertTrue(codes.latestUnconsumed(users.local().get().id()).get().isEmpty(),
                "no live code survives a failed send");
        assertBadInput("signup", service.resendSignUpCode(), "nothing is pending");
    }

    @Test
    void aWeakPasswordSendsNothing() {
        FetchError.Auth error = authError(service.requestSignUp(EMAIL, NAME, "short"));

        assertEquals(FetchError.Auth.Reason.WEAK_PASSWORD, error.reason());
        assertEquals("password.tooShort", error.op());
        assertTrue(mail.sent().isEmpty());
        assertTrue(codes.latestUnconsumed(users.local().get().id()).get().isEmpty());
    }

    @Test
    void anAlreadyClaimedRowIsEmailTakenBeforeAnyOtherCheck() {
        users.signUp(EMAIL, NAME, hasher.hash(PASSWORD), "ada.lovelace").get();

        FetchError.Auth error = authError(service.requestSignUp("other@example.com", NAME, "short"));

        assertEquals(FetchError.Auth.Reason.EMAIL_TAKEN, error.reason(),
                "the claim is checked before the password policy");
        assertTrue(mail.sent().isEmpty());
    }

    @Test
    void malformedPageInputIsBadInputAndSendsNothing() {
        assertBadInput("email", service.requestSignUp(null, NAME, PASSWORD));
        assertBadInput("email", service.requestSignUp("   ", NAME, PASSWORD));
        assertBadInput("email", service.requestSignUp("not-an-email", NAME, PASSWORD));
        assertBadInput("email", service.requestSignUp("a@b", NAME, PASSWORD));
        assertBadInput("email",
                service.requestSignUp("a@" + "x".repeat(250) + ".com", NAME, PASSWORD));
        assertBadInput("name", service.requestSignUp(EMAIL, null, PASSWORD));
        assertBadInput("name", service.requestSignUp(EMAIL, "   ", PASSWORD));
        FetchError.BadInput tooLong = assertInstanceOf(FetchError.BadInput.class,
                service.requestSignUp(EMAIL, "x".repeat(81), PASSWORD).getLeft());
        assertEquals("name", tooLong.field());
        assertEquals("too long", tooLong.reason());

        assertTrue(mail.sent().isEmpty());
        assertTrue(codes.latestUnconsumed(users.local().get().id()).get().isEmpty());
    }

    @Test
    void clearPendingEndsTheSignup() {
        requestAndMailedCode();

        service.clearPending();

        assertBadInput("signup", service.resendSignUpCode());
        assertEquals(FetchError.Auth.Reason.CODE_INVALID,
                authError(service.confirmSignUp("123456")).reason());
    }

    @Test
    void signingInChecksTheStoredHashAndOpensTheSession() {
        claim();

        AccountService.Gate gate = service.signIn(" Ada@Example.COM ", PASSWORD).get();

        assertEquals(AccountService.Kind.SIGNED_IN, gate.kind());
        assertEquals(EMAIL, gate.user().email(), "the address is trimmed and lowercased");
        assertEquals(gate.user().id(), sessions.read().get().get().userId());
    }

    @Test
    void aWrongPasswordAndAnUnknownAddressAnswerTheSame() {
        claim();
        assertTrue(service.signOut().get());

        assertEquals(FetchError.Auth.Reason.INVALID_CREDENTIALS,
                authError(service.signIn(EMAIL, "not-the-password")).reason());
        assertEquals(FetchError.Auth.Reason.INVALID_CREDENTIALS,
                authError(service.signIn("nobody@example.com", PASSWORD)).reason());
        assertTrue(sessions.read().get().isEmpty(), "no session opens on a refusal");
    }

    @Test
    void anUnclaimedRowCannotSignIn() {
        assertEquals(FetchError.Auth.Reason.INVALID_CREDENTIALS,
                authError(service.signIn(EMAIL, PASSWORD)).reason());
    }

    @Test
    void signingOutClosesTheSessionAndIsIdempotent() {
        claim();

        assertTrue(service.signOut().get());
        assertTrue(sessions.read().get().isEmpty(), "the row is gone");
        assertEquals(AccountService.Kind.SIGNED_OUT, service.current().get().kind());
        assertTrue(service.signOut().get(), "a second sign out is still a success");
    }

    @Test
    void aHashFromOlderParametersIsRewrittenOnASignIn() {
        claim();
        String stale = Password.hash(PASSWORD)
                .addRandomSalt(PasswordHasher.SALT_BYTES)
                .with(Argon2Function.getInstance(8192, 1, 1, 32, Argon2.ID))
                .getResult();
        assertTrue(users.setPassword(users.local().get().id(), stale).isRight());
        assertTrue(service.signOut().get());

        assertTrue(service.signIn(EMAIL, PASSWORD).isRight(), "the old row still signs in");

        String stored = users.credentials(EMAIL).get().get().passwordHash();
        assertNotEquals(stale, stored, "the stale hash is rewritten");
        assertTrue(hasher.verify(PASSWORD, stored), "the new hash still checks");
    }

    @Test
    void currentReportsSignUpThenSignedInThenSignedOut() {
        var fresh = service.current().get();
        assertEquals(AccountService.Kind.SIGNUP, fresh.kind());
        assertNull(fresh.user().email());

        String code = requestAndMailedCode();
        service.confirmSignUp(code).get();

        var signedIn = service.current().get();
        assertEquals(AccountService.Kind.SIGNED_IN, signedIn.kind());
        assertEquals(EMAIL, signedIn.user().email());

        sessions.clear().get();

        var signedOut = service.current().get();
        assertEquals(AccountService.Kind.SIGNED_OUT, signedOut.kind());
        assertEquals(EMAIL, signedOut.user().email());
    }

    @Test
    void signInWithoutRememberClearsTheSessionOnTheNextLaunch() {
        claim();
        assertTrue(service.signOut().get());

        assertTrue(service.signIn(EMAIL, PASSWORD, false).isRight());
        assertEquals(false, sessions.read().get().get().remember(),
                "the session is live for this run, marked not to persist");
        assertEquals(AccountService.Kind.SIGNED_OUT, service.current().get().kind(),
                "the next launch asks again");
        assertTrue(sessions.read().get().isEmpty(), "the unremembered row is gone");
    }

    @Test
    void aRememberedSignInKeepsTheSessionForTheNextLaunch() {
        claim();
        assertTrue(service.signOut().get());

        assertTrue(service.signIn(EMAIL, PASSWORD, true).isRight());

        assertEquals(AccountService.Kind.SIGNED_IN, service.current().get().kind());
        assertEquals(AccountService.Kind.SIGNED_IN, service.current().get().kind(),
                "a remembered row is not consumed by the launch read");
    }

    @Test
    void passwordResetMailsACodeAndWritesTheNewPassword() {
        claim();
        assertTrue(service.signOut().get());
        int before = mail.sent().size();

        assertTrue(service.requestPasswordReset(" Ada@Example.COM ").get());
        assertEquals(before + 1, mail.sent().size());
        Sent sent = mail.sent().getLast();
        assertEquals(EMAIL, sent.to());
        assertTrue(sent.subject().toLowerCase().contains("reset"), sent.subject());
        String code = sixDigits(sent.body());

        assertEquals(FetchError.Auth.Reason.CODE_INVALID,
                authError(service.confirmPasswordReset(EMAIL, WRONG_CODE,
                        "new-password-9")).reason());
        assertTrue(service.confirmPasswordReset(EMAIL, code, "new-password-9").get());

        assertEquals(FetchError.Auth.Reason.INVALID_CREDENTIALS,
                authError(service.signIn(EMAIL, PASSWORD)).reason());
        assertTrue(service.signIn(EMAIL, "new-password-9").isRight());
        assertEquals(FetchError.Auth.Reason.CODE_INVALID,
                authError(service.confirmPasswordReset(EMAIL, code,
                        "another-pass-9")).reason(),
                "the code is single-use");
    }

    @Test
    void anUnknownResetAddressSendsNothingButAnswersTheSame() {
        int before = mail.sent().size();

        assertTrue(service.requestPasswordReset("nobody@example.com").get());
        assertTrue(service.requestPasswordReset("not-an-email").isLeft(),
                "malformed input is still rejected");
        assertEquals(before, mail.sent().size());
        assertEquals(FetchError.Auth.Reason.CODE_INVALID,
                authError(service.confirmPasswordReset("nobody@example.com", "123456",
                        "new-password-9")).reason());
    }

    @Test
    void aWeakNewPasswordLeavesTheResetCodeUnspent() {
        claim();
        assertTrue(service.signOut().get());
        assertTrue(service.requestPasswordReset(EMAIL).get());
        String code = sixDigits(mail.sent().getLast().body());

        FetchError.Auth weak = authError(service.confirmPasswordReset(EMAIL, code, "short"));
        assertEquals(FetchError.Auth.Reason.WEAK_PASSWORD, weak.reason());
        assertEquals(0, liveCode().attempts(), "a weak password is not a wrong guess");
        assertTrue(service.confirmPasswordReset(EMAIL, code, "long-enough-9").isRight());
    }

    @Test
    void resetCodesObeyTheCooldownCapAndExpiry() {
        claim();
        assertTrue(service.signOut().get());
        assertTrue(service.requestPasswordReset(EMAIL).get());
        String first = sixDigits(mail.sent().getLast().body());

        assertBadInput("resend", service.requestPasswordReset(EMAIL));
        assertEquals(2, mail.sent().size(), "nothing is mailed inside the reset cooldown");

        clock.set(NOW + OtpCode.TTL_SECONDS + 1);
        assertEquals(FetchError.Auth.Reason.CODE_INVALID,
                authError(service.confirmPasswordReset(EMAIL, first, "new-password-9")).reason(),
                "an expired reset code is not a guess");

        // The signup row and the first reset already count as two of the five
        // hourly sends; three more fit, then the cap refuses the next one.
        long at = NOW + OtpCode.TTL_SECONDS + 1;
        for (int send = 3; send <= OtpCode.SEND_CAP_PER_HOUR; send++) {
            clock.set(at);
            assertTrue(service.requestPasswordReset(EMAIL).isRight(), "reset " + send);
            at += OtpCode.RESEND_COOLDOWN_SECONDS + 1;
        }
        clock.set(at);
        assertEquals(FetchError.Auth.Reason.TOO_MANY_ATTEMPTS,
                authError(service.requestPasswordReset(EMAIL)).reason());
    }

    @Test
    void theFifthWrongResetGuessLocksTheCodeAndResetClosesTheSession() {
        claim();
        assertTrue(service.requestPasswordReset(EMAIL).get());
        String code = sixDigits(mail.sent().getLast().body());

        for (int attempt = 1; attempt < OtpCode.MAX_ATTEMPTS; attempt++) {
            assertEquals(FetchError.Auth.Reason.CODE_INVALID,
                    authError(service.confirmPasswordReset(EMAIL, WRONG_CODE,
                            "new-password-9")).reason(),
                    "guesses do not spend the code while it is accepted");
            assertTrue(codes.latestUnconsumed(users.local().get().id()).get().isDefined());
            // Advance past each cooldown-free guess only; the code is live.
        }
        assertEquals(FetchError.Auth.Reason.TOO_MANY_ATTEMPTS,
                authError(service.confirmPasswordReset(EMAIL, WRONG_CODE,
                        "new-password-9")).reason());
        assertEquals(FetchError.Auth.Reason.TOO_MANY_ATTEMPTS,
                authError(service.confirmPasswordReset(EMAIL, code,
                        "new-password-9")).reason(),
                "the locked code rejects even the right digits");
        assertFalse(sessions.read().get().isEmpty(),
                "a failed reset leaves the session alone");

        // A fresh code after lock is still refused inside the 60 s cooldown;
        // once it passes, the new code works and ends the old session.
        clock.set(NOW + OtpCode.RESEND_COOLDOWN_SECONDS + 1);
        assertTrue(service.requestPasswordReset(EMAIL).get());
        String fresh = sixDigits(mail.sent().getLast().body());
        assertTrue(service.confirmPasswordReset(EMAIL, fresh, "new-password-9").isRight());
        assertTrue(sessions.read().get().isEmpty(), "a reset signs out any old session");
        assertEquals(AccountService.Kind.SIGNED_OUT, service.current().get().kind());
    }

    @Test
    void signupDerivesAHandleFromTheEmailWhenTheNameIsUnusable() {
        assertTrue(service.requestSignUp("ada@example.com", "!!", PASSWORD).isRight());
        var fromEmail = service.confirmSignUp(sixDigits(mail.sent().getLast().body()));
        assertEquals("ada", fromEmail.get().username());
    }

    @Test
    void signupFallsBackToUserPlusRowIdWhenNameAndEmailHaveNoHandle() {
        assertTrue(service.requestSignUp("x@example.com", "!!", PASSWORD).isRight());
        var fallback = service.confirmSignUp(sixDigits(mail.sent().getLast().body()));
        assertEquals("user1", fallback.get().username());
    }

    @Test
    void saveProfilePersistsIdentityPhotoAndBannerForTheSignedInRow() {
        claim();
        String photo = dataUri("image/png", new byte[]{1, 2, 3});
        String banner = dataUri("video/webm", new byte[]{4, 5, 6});

        var saved = service.saveProfile("  Vincent van Gogh  ", " vincent ",
                " VINCENT@Example.COM ", photo, banner).get();

        assertEquals("Vincent van Gogh", saved.name());
        assertEquals("vincent", saved.username());
        assertEquals("vincent@example.com", saved.email());
        assertEquals(photo, saved.photo());
        assertEquals(banner, saved.banner());
        assertEquals(saved, users.local().get());

        var cleared = service.saveProfile("Vincent", "vincent", "vincent@example.com",
                null, "   ").get();
        assertNull(cleared.photo());
        assertNull(cleared.banner());
        assertEquals("Vincent", service.current().get().user().name());
    }

    @Test
    void saveProfileRequiresAnOpenSession() {
        assertEquals(FetchError.Auth.Reason.NOT_LOGGED_IN,
                authError(service.saveProfile("Vincent", "vincent", "vincent@example.com",
                        null, null)).reason(),
                "an unclaimed row has no profile to edit");

        claim();
        assertTrue(service.signOut().get());
        User before = users.local().get();
        assertEquals(FetchError.Auth.Reason.NOT_LOGGED_IN,
                authError(service.saveProfile("Vincent", "vincent", "vincent@example.com",
                        null, null)).reason(),
                "a claimed row without a session cannot save");
        assertEquals(before, users.local().get());
    }

    @Test
    void saveProfileRejectsMalformedFieldsAndLeavesTheRowUntouched() {
        claim();
        User before = users.local().get();

        assertBadInput("name", service.saveProfile("A", "vincent", "vincent@example.com",
                null, null));
        assertBadInput("name", service.saveProfile("x".repeat(49), "vincent",
                "vincent@example.com", null, null));
        assertBadInput("username", service.saveProfile("Vincent", "ab",
                "vincent@example.com", null, null));
        assertBadInput("username", service.saveProfile("Vincent", "not valid",
                "vincent@example.com", null, null));
        assertBadInput("email", service.saveProfile("Vincent", "vincent",
                "not-an-email", null, null));
        assertBadInput("email", service.saveProfile("Vincent", "vincent",
                "vincent@example.c", null, null));
        assertBadInput("photo", service.saveProfile("Vincent", "vincent",
                "vincent@example.com", "data:video/webm;base64,AAAA", null));
        assertBadInput("photo", service.saveProfile("Vincent", "vincent",
                "vincent@example.com", "data:image/png;base64,not base64!", null));
        assertBadInput("photo", service.saveProfile("Vincent", "vincent",
                "vincent@example.com", "https://example.com/a.png", null));
        assertBadInput("banner", service.saveProfile("Vincent", "vincent",
                "vincent@example.com", null, "data:text/plain;base64,AAAA"));
        assertBadInput("banner", service.saveProfile("Vincent", "vincent",
                "vincent@example.com", null, "data:audio/mpeg;base64,AAAA"));
        assertBadInput("photo", service.saveProfile("Vincent", "vincent",
                "vincent@example.com", dataUri("image/png", new byte[2 * 1024 * 1024 + 1]),
                null));
        assertBadInput("banner", service.saveProfile("Vincent", "vincent",
                "vincent@example.com", null,
                dataUri("video/webm", new byte[8 * 1024 * 1024 + 1])));

        assertEquals(before, users.local().get());
    }

    @Test
    void saveProfileAcceptsMediaAtEachLimit() {
        claim();
        String photo = dataUri("image/png", new byte[2 * 1024 * 1024]);
        String banner = dataUri("video/webm", new byte[8 * 1024 * 1024]);

        var saved = service.saveProfile("Vincent", "vincent", "vincent@example.com",
                photo, banner).get();

        assertEquals(photo, saved.photo());
        assertEquals(banner, saved.banner());
    }

    // --------------------------------------------------------------- helpers

    private static String dataUri(String mime, byte[] bytes) {
        return "data:" + mime + ";base64," + Base64.getEncoder().encodeToString(bytes);
    }

    /** Signs up and confirms, leaving the row claimed and the session open. */
    private void claim() {
        String code = requestAndMailedCode();
        assertTrue(service.confirmSignUp(code).isRight(), "the mailed code claims the row");
    }

    private String requestAndMailedCode() {
        assertTrue(service.requestSignUp(EMAIL, NAME, PASSWORD).isRight(), "signup is accepted");
        return sixDigits(mail.sent().getLast().body());
    }

    private ResetCode liveCode() {
        return codes.latestUnconsumed(users.local().get().id()).get().get();
    }

    private static String sixDigits(String body) {
        Matcher matcher = SIX_DIGITS.matcher(body);
        assertTrue(matcher.find(), "the mail carries a six-digit code: " + body);
        return matcher.group();
    }

    private static FetchError.Auth authError(Either<FetchError, ?> result) {
        return assertInstanceOf(FetchError.Auth.class, result.getLeft());
    }

    private static void assertBadInput(String field, Either<FetchError, ?> result) {
        assertBadInput(field, result, "");
    }

    private static void assertBadInput(String field, Either<FetchError, ?> result, String message) {
        FetchError.BadInput bad = assertInstanceOf(FetchError.BadInput.class, result.getLeft(),
                message);
        assertEquals(field, bad.field(), message);
    }

    /** A clock the test moves forward without rebuilding the service. */
    private static final class MutableClock extends Clock {

        private Instant instant;

        private MutableClock(long epochSecond) {
            this.instant = Instant.ofEpochSecond(epochSecond);
        }

        void set(long epochSecond) {
            this.instant = Instant.ofEpochSecond(epochSecond);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return instant;
        }
    }

    private record Sent(String to, String subject, String body) {
    }

    /** Records every mail; it fails instead while {@link #failure} is set. */
    private static final class RecordingEmailSender implements EmailSender {

        private final List<Sent> sent = new ArrayList<>();
        private FetchError failure;

        @Override
        public Either<FetchError, Boolean> send(String to, String subject, String body) {
            if (failure != null) {
                return Either.left(failure);
            }
            sent.add(new Sent(to, subject, body));
            return Either.right(true);
        }

        void failWith(FetchError error) {
            this.failure = error;
        }

        List<Sent> sent() {
            return sent;
        }
    }
}
