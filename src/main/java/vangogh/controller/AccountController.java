package vangogh.controller;

import build.krema.core.KremaCommand;
import vangogh.account.AccountService;
import vangogh.account.MailConfig;
import vangogh.account.SmtpEmailSender;
import vangogh.controller.AccountReply.AccountView;
import vangogh.error.FetchError;
import vangogh.storage.Database;
import vangogh.storage.model.User;

import java.time.Clock;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

/**
 * The account gate's IPC surface: which screen to show, the signup that mails
 * a code and claims the one profile row, and the sign-in and sign-out that open
 * and close the session once the row is claimed.
 *
 * <p>{@link #loadAccount} is a small synchronous read on the UI thread — the
 * Windows Krema constraint ({@code engine.eval} is dropped off the UI thread)
 * rules out the kickoff/drain dance for a read that needs none of it.
 * Everything that hashes a password or sends mail is asynchronous: the request
 * returns a generation and the page drains {@link #pollSignUp} until it answers
 * something other than {@code pending}.
 *
 * <p>The async commands — signup, resend, confirm, sign-in and password reset —
 * share one drain and one generation counter, because the page only ever has
 * one form in flight. Each worker wraps its service call and <em>always</em> parks an
 * outcome — a thrown error included — so the one-slot drain can never be left
 * pending forever. The controller owns that guarantee, not the sender:
 * {@link HttpEmailSender} has a path that can throw before it returns a value.
 */
public class AccountController {

    /** Shown on the code screen once a mail was accepted. */
    private static final String CODE_SENT_NOTICE = "check your inbox for the code";
    /** Shown on the reset screen: never confirms whether the address exists. */
    private static final String RESET_CODE_SENT_NOTICE =
            "if that address has an account, a code is on its way";
    /** Shown on the sign-in form after a reset succeeded. */
    private static final String RESET_DONE_NOTICE =
            "your password has been updated — sign in with your new password";

    private final AccountService service;
    private final ExecutorService executor;

    private final LatestResult<Outcome> pending = new LatestResult<>();
    private final AtomicInteger signupGeneration = new AtomicInteger();

    /**
     * The app's wiring: the shared database (never a second connection) and the
     * SMTP sender from {@code mail.conf}. A missing or unreadable file is a
     * config with no server, so the flow answers "email is not configured".
     */
    public AccountController(Database database) {
        this(new AccountService(database,
                        new SmtpEmailSender(MailConfig.read(MailConfig.CONFIG_PATH)
                                .getOrElse(MailConfig.none())),
                        Clock.systemUTC()),
                accountIo());
    }

    /** Test seam: a fake sender, a fixed clock and an executor the test owns. */
    AccountController(AccountService service, ExecutorService executor) {
        this.service = service;
        this.executor = executor;
    }

    /** The gate's screen: signed in, first-run signup, or signed out. */
    @KremaCommand
    public AccountReply loadAccount() {
        return service.current().fold(
                error -> new AccountReply("error", FetchError.uiMessage(error), null, null),
                gate -> switch (gate.kind()) {
                    case SIGNED_IN -> new AccountReply("ok", null, view(gate.user()), null);
                    case SIGNUP -> new AccountReply("signup", null, null, null);
                    case SIGNED_OUT -> new AccountReply("signed-out", null, null, null);
                });
    }

    /** Validates the form and mails a code; returns the generation to poll. */
    @KremaCommand
    public int requestSignUp(String email, String password, String name) {
        return submit(() -> service.requestSignUp(email, name, password)
                .fold(AccountController::errorOutcome, sent -> codeSent()));
    }

    /** Sends another code for the parked signup; returns the generation to poll. */
    @KremaCommand
    public int requestResendSignUpCode() {
        return submit(() -> service.resendSignUpCode()
                .fold(AccountController::errorOutcome, sent -> codeSent()));
    }

    /** Redeems the mailed code; returns the generation to poll. */
    @KremaCommand
    public int requestConfirmSignUp(String code) {
        return submit(() -> service.confirmSignUp(code)
                .fold(AccountController::errorOutcome,
                        user -> new Outcome("ok", null, view(user), null)));
    }

    /**
     * Checks the password and opens the session; returns the generation to
     * poll. {@code remember} false keeps the row for this run only, so the next
     * launch asks for the password again.
     */
    @KremaCommand
    public int requestSignIn(String email, String password, boolean remember) {
        return submit(() -> service.signIn(email, password, remember)
                .fold(AccountController::errorOutcome,
                        gate -> new Outcome("ok", null,
                                gate.user() == null ? null : view(gate.user()), null)));
    }

    /** Mails a reset code; returns the generation to poll. */
    @KremaCommand
    public int requestPasswordReset(String email) {
        return submit(() -> service.requestPasswordReset(email)
                .fold(AccountController::errorOutcome,
                        sent -> new Outcome("code-sent", null, null, RESET_CODE_SENT_NOTICE)));
    }

    /** Confirms a reset code and writes the new password; returns the generation to poll. */
    @KremaCommand
    public int requestConfirmPasswordReset(String email, String code, String password) {
        return submit(() -> service.confirmPasswordReset(email, code, password)
                .fold(AccountController::errorOutcome,
                        done -> new Outcome("ok", null, null, RESET_DONE_NOTICE)));
    }

    /** Drains the reset slot, the page's own name for the shared drain. */
    @KremaCommand
    public AccountReply pollPasswordReset(int generation) {
        return pollSignUp(generation);
    }

    /**
     * Drains the sign-in slot. Sign-in and signup share one slot and one
     * generation counter, so this is the same drain under the page's own name.
     */
    @KremaCommand
    public AccountReply pollSignIn(int generation) {
        return pollSignUp(generation);
    }

    /**
     * Ends the session. One DELETE with no hashing and no network, so it answers
     * on the UI thread like {@link #loadAccount}.
     */
    @KremaCommand
    public AccountReply requestSignOut() {
        return service.signOut().fold(
                error -> new AccountReply("error", FetchError.uiMessage(error), null, null),
                done -> new AccountReply("signed-out", null, null, null));
    }

    /**
     * Saves the profile editor's identity and media. One SQLite update with no
     * network or hashing, so it answers on the UI thread like the launch read.
     */
    @KremaCommand
    public AccountReply saveProfile(String name, String username, String email,
                                    String photo, String banner) {
        return service.saveProfile(name, username, email, photo, banner).fold(
                error -> new AccountReply("error", FetchError.uiMessage(error), null, null),
                user -> new AccountReply("ok", null, view(user), null));
    }

    /** Drains the signup slot; "pending" means the worker has not parked yet. */
    @KremaCommand
    public AccountReply pollSignUp(int generation) {
        return pending.take(generation)
                .map(outcome -> new AccountReply(outcome.status(), outcome.error(),
                        outcome.account(), outcome.notice()))
                .getOrElse(() -> new AccountReply("pending", null, null, null));
    }

    // --------------------------------------------------------------- workers

    /**
     * Bumps the generation, clears the one slot and runs {@code work} on the
     * account IO thread. Whatever happens, an outcome is parked for this
     * generation.
     */
    private int submit(Supplier<Outcome> work) {
        int request = signupGeneration.incrementAndGet();
        pending.clear();
        executor.submit(() -> {
            Outcome outcome;
            try {
                outcome = work.get();
            } catch (Throwable error) {
                outcome = unexpected(error);
            }
            pending.park(request, outcome);
        });
        return request;
    }

    private static ExecutorService accountIo() {
        return Executors.newSingleThreadExecutor(task -> {
            Thread thread = new Thread(task, "account-io");
            thread.setDaemon(true);
            return thread;
        });
    }

    private static Outcome codeSent() {
        return new Outcome("code-sent", null, null, CODE_SENT_NOTICE);
    }

    private static Outcome errorOutcome(FetchError error) {
        return new Outcome("error", FetchError.uiMessage(error), null, null);
    }

    /** An exception outside the error vocabulary still gets a readable message. */
    private static Outcome unexpected(Throwable error) {
        String message = error.getMessage();
        return new Outcome("error", message == null || message.isBlank()
                ? "the request failed: " + error.getClass().getSimpleName()
                : message, null, null);
    }

    private static AccountView view(User user) {
        return new AccountView(user.id(), user.name(), user.email(), user.createdAt(),
                user.username(), user.photo(), user.banner());
    }

    /** One parked answer; the reply is built from it on the UI thread. */
    private record Outcome(String status, String error, AccountView account, String notice) {
    }
}
