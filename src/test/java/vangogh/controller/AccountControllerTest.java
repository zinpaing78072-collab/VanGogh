package vangogh.controller;

import io.vavr.control.Either;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.account.AccountService;
import vangogh.account.EmailSender;
import vangogh.error.FetchError;
import vangogh.storage.Database;
import vangogh.storage.SessionRepository;
import vangogh.storage.UserRepository;

import java.io.IOException;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The account gate's IPC surface, against a real temp database and a fake
 * sender. The page contract is the one the other controllers keep: a request
 * returns a generation at once and the drain answers until it is no longer
 * {@code pending}; a synchronous read answers immediately.
 */
class AccountControllerTest {

    private static final String EMAIL = "ada@example.com";
    private static final String NAME = "Ada Lovelace";
    private static final String PASSWORD = "kq7mz2vx9";

    private static final Pattern SIX_DIGITS = Pattern.compile("\\b\\d{6}\\b");

    @TempDir
    Path temp;

    private Database database;
    private ExecutorService io;
    private List<String> mailed;

    @BeforeEach
    void setUp() {
        database = Database.open(temp.resolve("vangogh.db"));
        io = Executors.newSingleThreadExecutor();
        mailed = Collections.synchronizedList(new ArrayList<>());
    }

    @AfterEach
    void tearDown() {
        io.shutdownNow();
        database.close();
    }

    @Test
    void requestSignUpReturnsWhileTheMailIsStillInFlight() throws Exception {
        Gate gate = new Gate();
        AccountController controller = controller((to, subject, body) -> {
            gate.enter();
            mailed.add(body);
            return Either.right(true);
        });

        int generation = controller.requestSignUp(EMAIL, PASSWORD, NAME);

        // The Krema handler runs on the UI thread: it must kick off the send
        // and return at once.
        gate.awaitStarted();
        assertEquals("pending", controller.pollSignUp(generation).status(),
                "requestSignUp returned only after the mail was sent — UI-thread freeze");

        gate.release();
        assertEquals("code-sent", drain(controller, generation).status());
    }

    @Test
    void aFailedSendDrainsItsUiMessage() throws Exception {
        FetchError failure = new FetchError.Transport("mail send", new IOException("down"));
        AccountController controller = controller((to, subject, body) -> Either.left(failure));

        AccountReply reply = drain(controller, controller.requestSignUp(EMAIL, PASSWORD, NAME));

        assertEquals("error", reply.status());
        assertEquals("mail send failed: down", reply.error());
    }

    @Test
    void aSenderThatThrowsStillDrainsAnError() throws Exception {
        // A sender that throws instead of returning a value must still park an
        // answer; a drain that is never parked would leave the page spinning.
        AccountController controller = controller((to, subject, body) -> {
            throw new IllegalStateException("the key has a control character");
        });

        AccountReply reply = drain(controller, controller.requestSignUp(EMAIL, PASSWORD, NAME));

        assertEquals("error", reply.status());
        assertEquals("the key has a control character", reply.error());
    }

    @Test
    void aThrowWithNoMessageStillDrainsReadableText() throws Exception {
        AccountController controller = controller((to, subject, body) -> {
            throw new IllegalStateException();
        });

        AccountReply reply = drain(controller, controller.requestSignUp(EMAIL, PASSWORD, NAME));

        assertEquals("error", reply.status());
        assertNotNull(reply.error());
        assertFalse(reply.error().isBlank());
    }

    @Test
    void confirmingTheMailedCodeDrainsOkWithTheAccount() throws Exception {
        AccountController controller = controller(recording());

        assertEquals("code-sent",
                drain(controller, controller.requestSignUp(EMAIL, PASSWORD, NAME)).status());

        AccountReply reply = drain(controller, controller.requestConfirmSignUp(mailedCode()));

        assertEquals("ok", reply.status());
        assertNull(reply.error());
        assertNotNull(reply.account());
        assertEquals(EMAIL, reply.account().email());
        assertEquals(NAME, reply.account().name());
        assertEquals("ada.lovelace", reply.account().username());
        assertNull(reply.account().photo());
        assertNull(reply.account().banner());
        assertTrue(reply.account().createdAt() > 0, "member since comes from the stored row");
    }

    @Test
    void aResendDrainsCodeSentOnTheSharedSlot() throws Exception {
        MutableClock clock = new MutableClock(1_700_000_000L);
        AccountController controller = new AccountController(
                new AccountService(database, recording(), clock), io);

        assertEquals("code-sent",
                drain(controller, controller.requestSignUp(EMAIL, PASSWORD, NAME)).status());

        clock.set(1_700_000_000L + 60);
        assertEquals("code-sent", drain(controller, controller.requestResendSignUpCode()).status());
        assertEquals(2, mailed.size(), "a second code is mailed once the cooldown passed");

        AccountReply tooSoon = drain(controller, controller.requestResendSignUpCode());
        assertEquals("error", tooSoon.status());
        assertEquals("resend: wait a minute before requesting another code", tooSoon.error());
    }

    @Test
    void loadAccountReportsSignupThenSignedInThenSignedOut() throws Exception {
        AccountController controller = controller(recording());

        AccountReply fresh = controller.loadAccount();
        assertEquals("signup", fresh.status(), "a fresh database has no claimed profile");
        assertNull(fresh.account());

        assertEquals("code-sent",
                drain(controller, controller.requestSignUp(EMAIL, PASSWORD, NAME)).status());
        assertEquals("ok",
                drain(controller, controller.requestConfirmSignUp(mailedCode())).status());

        AccountReply signedIn = controller.loadAccount();
        assertEquals("ok", signedIn.status());
        assertEquals(EMAIL, signedIn.account().email());

        new SessionRepository(database).clear().get();

        AccountReply signedOut = controller.loadAccount();
        assertEquals("signed-out", signedOut.status());
    }

    @Test
    void saveProfilePersistsIdentityPhotoAndBannerAcrossLoads() throws Exception {
        AccountController controller = controller(recording());
        claim(controller);
        String photo = "data:image/png;base64,AQID";
        String banner = "data:video/webm;base64,BAUG";

        AccountReply saved = controller.saveProfile("Vincent van Gogh", "vincent",
                " VINCENT@Example.com ", photo, banner);

        assertEquals("ok", saved.status());
        assertNull(saved.error());
        assertNotNull(saved.account());
        assertEquals("Vincent van Gogh", saved.account().name());
        assertEquals("vincent", saved.account().username());
        assertEquals("vincent@example.com", saved.account().email());
        assertEquals(photo, saved.account().photo());
        assertEquals(banner, saved.account().banner());
        assertEquals(saved.account(), controller.loadAccount().account(),
                "a relaunch-shaped read returns the same persisted profile");

        AccountReply cleared = controller.saveProfile("Vincent", "vincent",
                "vincent@example.com", null, null);
        assertEquals("ok", cleared.status());
        assertNull(cleared.account().photo());
        assertNull(cleared.account().banner());
    }

    @Test
    void saveProfileSurfacesValidationAndRefusesSignedOutWrites() throws Exception {
        AccountController controller = controller(recording());

        AccountReply signedOut = controller.saveProfile("Vincent", "vincent",
                "vincent@example.com", null, null);
        assertEquals("error", signedOut.status());
        assertEquals("you are not signed in", signedOut.error());
        assertNull(signedOut.account());

        claim(controller);
        for (String[] malformed : new String[][]{
                {"A", "vincent", "vincent@example.com"},
                {"Vincent", "bad name", "vincent@example.com"},
                {"Vincent", "vincent", "not-an-email"}}) {
            AccountReply refused = controller.saveProfile(malformed[0], malformed[1],
                    malformed[2], null, null);
            assertEquals("error", refused.status());
            assertNotNull(refused.error());
            assertFalse(refused.error().isBlank());
            assertNull(refused.account());
        }
        assertEquals(NAME, controller.loadAccount().account().name(),
                "a refused save leaves the stored identity untouched");
    }

    @Test
    void signInAndSignOutMoveTheGateAndOpenTheSessionAgain() throws Exception {
        AccountController controller = controller(recording());
        assertEquals("code-sent",
                drain(controller, controller.requestSignUp(EMAIL, PASSWORD, NAME)).status());
        assertEquals("ok",
                drain(controller, controller.requestConfirmSignUp(mailedCode())).status());

        AccountReply out = controller.requestSignOut();
        assertEquals("signed-out", out.status());
        assertNull(out.account());
        assertEquals("signed-out", controller.loadAccount().status(), "the row is gone");

        AccountReply wrong = drainSignIn(controller,
                controller.requestSignIn(EMAIL, "not-the-password"));
        assertEquals("error", wrong.status());
        assertEquals("email or password is incorrect", wrong.error());

        AccountReply back = drainSignIn(controller, controller.requestSignIn(EMAIL, PASSWORD));
        assertEquals("ok", back.status());
        assertNotNull(back.account());
        assertEquals(EMAIL, back.account().email());
        assertEquals("ok", controller.loadAccount().status(), "the session is open again");
    }

    @Test
    void signingOutOfAnEmptyDatabaseStillAnswersSignedOut() {
        AccountController controller = controller(recording());

        assertEquals("signed-out", controller.requestSignOut().status(),
                "signing out is idempotent");
    }

    @Test
    void loadAccountMapsAStorageFailureToItsMessage() {
        AccountController controller = controller(recording());
        database.close();

        AccountReply reply = controller.loadAccount();

        assertEquals("error", reply.status());
        assertNotNull(reply.error());
        assertFalse(reply.error().isBlank());
    }

    @Test
    void noReplyCarriesThePasswordTheStoredHashOrTheMailKey() throws Exception {
        // The key belongs to the sender, never to the reply shape. The hash is
        // the one thing a leaky field would most plausibly carry.
        String mailKey = "re_live_never_cross_the_bridge";
        AccountController controller = controller(recording());

        List<AccountReply> replies = new ArrayList<>();
        replies.add(controller.loadAccount());

        int signup = controller.requestSignUp(EMAIL, PASSWORD, NAME);
        replies.add(controller.pollSignUp(signup));
        replies.add(drain(controller, signup));

        replies.add(drain(controller, controller.requestConfirmSignUp(mailedCode())));
        replies.add(controller.loadAccount());
        replies.add(controller.saveProfile(NAME, "ada.lovelace", EMAIL, null, null));

        String storedHash = new UserRepository(database).credentials(EMAIL)
                .get().get().passwordHash();
        for (AccountReply reply : replies) {
            String printed = reply.toString();
            assertFalse(printed.contains(PASSWORD), printed);
            assertFalse(printed.contains(storedHash), "the stored hash never crosses the bridge");
            assertFalse(printed.contains(mailKey), "the mail key never crosses the bridge");
        }
    }

    // --------------------------------------------------------------- helpers

    /** The controller on this test's database, its fake sender and its executor. */
    private AccountController controller(EmailSender sender) {
        return new AccountController(
                new AccountService(database, sender, Clock.systemUTC()), io);
    }

    /** A sender that accepts every mail and records its body. */
    private EmailSender recording() {
        return (to, subject, body) -> {
            mailed.add(body);
            return Either.right(true);
        };
    }

    /** Drains pollSignUp until this generation resolves (2s deadline). */
    private static AccountReply drain(AccountController controller, int generation)
            throws InterruptedException {
        return drainUntil(controller, generation, false);
    }

    /** Drains pollSignIn, the page's own name for the same slot. */
    private static AccountReply drainSignIn(AccountController controller, int generation)
            throws InterruptedException {
        return drainUntil(controller, generation, true);
    }

    private static AccountReply drainUntil(AccountController controller, int generation,
                                          boolean signIn) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 2000;
        AccountReply reply = null;
        while (System.currentTimeMillis() < deadline) {
            reply = signIn
                    ? controller.pollSignIn(generation)
                    : controller.pollSignUp(generation);
            if (!"pending".equals(reply.status())) {
                return reply;
            }
            Thread.sleep(10);
        }
        return reply;
    }

    private String mailedCode() {
        String body = mailed.getLast();
        Matcher matcher = SIX_DIGITS.matcher(body);
        assertTrue(matcher.find(), "the mail carries a six-digit code: " + body);
        return matcher.group();
    }

    /** Signs up and confirms, leaving the claimed row signed in. */
    private void claim(AccountController controller) throws InterruptedException {
        assertEquals("code-sent",
                drain(controller, controller.requestSignUp(EMAIL, PASSWORD, NAME)).status());
        assertEquals("ok",
                drain(controller, controller.requestConfirmSignUp(mailedCode())).status());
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
}
