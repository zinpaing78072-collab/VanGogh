package vangogh.account;

import io.vavr.control.Either;
import vangogh.error.FetchError;
import vangogh.storage.Database;
import vangogh.storage.PasswordResetRepository;
import vangogh.storage.SessionRepository;
import vangogh.storage.UserRepository;
import vangogh.storage.model.Credentials;
import vangogh.storage.model.ResetCode;
import vangogh.storage.model.SessionRow;
import vangogh.storage.model.User;

import java.security.SecureRandom;
import java.time.Clock;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Pattern;

/**
 * The account flow: decide which screen the gate shows, mail a six-digit code,
 * claim the one profile row when the code comes back, and sign the claimed
 * profile in and out.
 *
 * <p>Every method is synchronous and touches the database or the mail provider,
 * so a caller runs it on its IO thread; the only mutable state is
 * {@link #pending}, and that state is the service's, not a controller's.
 *
 * <p>The order in {@link #requestSignUp} is deliberate: nothing is written and
 * no mail is sent until the row is known to be unclaimed, the page input is
 * valid and the password is acceptable. The code is mailed <em>before</em> the
 * row is issued, so a provider failure leaves neither a live code nor a claimed
 * profile; an issue failure after a successful send only costs an unusable
 * code.
 */
public final class AccountService {

    /** The mail's subject; the body is built around the code. */
    private static final String SUBJECT = "Your Van Gogh confirmation code";

    private static final int MAX_EMAIL_LENGTH = 254;
    private static final int MAX_NAME_LENGTH = 80;

    /** RFC 5322 is far larger than this; the shape check only rejects obvious typos. */
    private static final Pattern EMAIL_SHAPE =
            Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");

    /** A page can only submit six decimal digits; anything else is not a guess. */
    private static final Pattern SIX_DIGITS = Pattern.compile("\\d{6}");

    private static final SecureRandom RANDOM = new SecureRandom();

    private final UserRepository users;
    private final PasswordResetRepository codes;
    private final SessionRepository sessions;
    private final PasswordHasher hasher;
    private final PasswordPolicy policy;
    private final EmailSender mail;
    private final Clock clock;

    /**
     * The signup between the mail and the confirmation. It is empty before the
     * first request, after a confirmation, and after the gate starts over.
     */
    private final AtomicReference<PendingSignup> pending = new AtomicReference<>();

    public AccountService(UserRepository users, PasswordResetRepository codes,
                          SessionRepository sessions, PasswordHasher hasher,
                          PasswordPolicy policy, EmailSender mail, Clock clock) {
        this.users = users;
        this.codes = codes;
        this.sessions = sessions;
        this.hasher = hasher;
        this.policy = policy;
        this.mail = mail;
        this.clock = clock;
    }

    /** The app's wiring: the default repositories over one open database. */
    public AccountService(Database database, EmailSender mail, Clock clock) {
        this(new UserRepository(database),
                new PasswordResetRepository(database),
                new SessionRepository(database),
                new PasswordHasher(),
                new PasswordPolicy(),
                mail,
                clock);
    }

    /**
     * Which screen the gate shows. A stored session whose user row is gone is
     * treated as signed out and the dead row is cleared, so a hand-edited
     * database cannot crash the gate.
     */
    public Either<FetchError, Gate> current() {
        return sessions.read().flatMap(session ->
                session.fold(this::withoutSession, this::withSession));
    }

    /**
     * Validates the form, mails a code and parks the pending signup. A row that
     * already carries an email is {@code EMAIL_TAKEN} before the password is
     * hashed, and every later failure leaves the account untouched.
     */
    public Either<FetchError, Boolean> requestSignUp(String email, String name, String password) {
        return users.local().flatMap(user -> {
            if (user.email() != null) {
                return Either.<FetchError, Boolean>left(
                        auth("signup", FetchError.Auth.Reason.EMAIL_TAKEN));
            }
            return validEmail(email).flatMap(normalised ->
                    validName(name).flatMap(cleanName ->
                            policy.check(password).flatMap(accepted ->
                                    sendSignUpCode(user.id(), normalised, cleanName,
                                            hasher.hash(accepted)))));
        });
    }

    /**
     * Sends another code for the parked signup. The cooldown is measured from
     * the newest mail; issuing supersedes the previous row, so only the newest
     * code can be confirmed. The hourly cap counts spent rows too.
     */
    public Either<FetchError, Boolean> resendSignUpCode() {
        PendingSignup current = pending.get();
        if (current == null) {
            return badInput("signup", "start again");
        }
        long now = epochSeconds();
        if (now - current.issuedAt() < OtpCode.RESEND_COOLDOWN_SECONDS) {
            return badInput("resend", "wait a minute before requesting another code");
        }
        return users.local().flatMap(user -> sendsAllowed(user.id(), now)
                .flatMap(allowed -> allowed
                        ? deliver(user.id(), current.email(), current.name(),
                                current.passwordHash(), now)
                        : Either.<FetchError, Boolean>left(tooManyAttempts("signup.resend"))));
    }

    /**
     * Redeems the mailed code: spends the live row, claims the profile and opens
     * the session. A wrong guess counts against the row, and the fifth one
     * answers {@code TOO_MANY_ATTEMPTS}; expiry is reported as
     * {@code CODE_INVALID} without spending an attempt.
     */
    public Either<FetchError, User> confirmSignUp(String code) {
        PendingSignup current = pending.get();
        if (current == null || !isSixDigits(code)) {
            return Either.left(auth("signup.confirm", FetchError.Auth.Reason.CODE_INVALID));
        }
        long now = epochSeconds();
        return users.local()
                .flatMap(user -> codes.latestUnconsumed(user.id()))
                .flatMap(live -> live.fold(
                        () -> Either.<FetchError, User>left(
                                auth("signup.confirm", FetchError.Auth.Reason.CODE_INVALID)),
                        row -> verifyAndClaim(row, code.strip(), current, now)));
    }

    /** Forgets the parked signup; the gate's "start over" path calls this. */
    public void clearPending() {
        pending.set(null);
    }

    /**
     * Signs the claimed profile back in: the stored hash must check, and only
     * then does the session open. A wrong password, an unknown address and an
     * unclaimed row all answer {@code INVALID_CREDENTIALS}, so the gate never
     * says which addresses exist.
     */
    public Either<FetchError, Gate> signIn(String email, String password) {
        if (password == null || password.isBlank()) {
            return Either.left(wrongCredentials());
        }
        return users.credentials(email).flatMap(found -> found.fold(
                () -> Either.<FetchError, Gate>left(wrongCredentials()),
                credentials -> !hasher.verify(password, credentials.passwordHash())
                        ? Either.<FetchError, Gate>left(wrongCredentials())
                        : refreshAndOpen(credentials, password)));
    }

    /**
     * Ends the session; {@code true} whether or not one was open. The parked
     * signup goes too, so signing back in starts from the password rather than
     * from a half-finished signup.
     */
    public Either<FetchError, Boolean> signOut() {
        pending.set(null);
        return sessions.clear();
    }

    // --------------------------------------------------------------- helpers

    private Either<FetchError, Gate> withoutSession() {
        return users.local().map(user -> new Gate(
                user.email() == null ? Kind.SIGNUP : Kind.SIGNED_OUT, user));
    }

    /**
     * A hash issued with older parameters is rewritten on a good password, so
     * raising the cost reaches the rows that already exist.
     */
    private Either<FetchError, Gate> refreshAndOpen(Credentials credentials, String password) {
        Either<FetchError, User> user = hasher.needsRehash(credentials.passwordHash())
                ? users.setPassword(credentials.id(), hasher.hash(password))
                : users.local();
        return user.flatMap(found -> sessions.write(found.id(), epochSeconds())
                .map(row -> new Gate(Kind.SIGNED_IN, found)));
    }

    private Either<FetchError, Gate> withSession(SessionRow session) {
        return users.find(session.userId()).flatMap(found -> found.fold(
                () -> sessions.clear().map(cleared -> new Gate(Kind.SIGNED_OUT, null)),
                user -> Either.<FetchError, Gate>right(new Gate(Kind.SIGNED_IN, user))));
    }

    private Either<FetchError, Boolean> sendSignUpCode(long userId, String email, String name,
                                                      String passwordHash) {
        long now = epochSeconds();
        return sendsAllowed(userId, now).flatMap(allowed -> allowed
                ? deliver(userId, email, name, passwordHash, now)
                : Either.<FetchError, Boolean>left(tooManyAttempts("signup.send")));
    }

    private Either<FetchError, Boolean> sendsAllowed(long userId, long now) {
        return codes.sendsInLastHour(userId, now)
                .map(sends -> sends < OtpCode.SEND_CAP_PER_HOUR);
    }

    /**
     * Mails the code first and issues its row only after the provider accepted
     * it, so a failed send cannot leave a code that works.
     */
    private Either<FetchError, Boolean> deliver(long userId, String email, String name,
                                                String passwordHash, long now) {
        String code = OtpCode.generate(RANDOM);
        return mail.send(email, SUBJECT, body(code))
                .flatMap(sent -> codes.issue(userId, OtpCode.hash(code), now,
                        OtpCode.TTL_SECONDS))
                .map(issued -> {
                    pending.set(new PendingSignup(email, name, passwordHash, now));
                    return true;
                });
    }

    private Either<FetchError, User> verifyAndClaim(ResetCode row, String code,
                                                    PendingSignup current, long now) {
        if (row.expiresAt() <= now) {
            return Either.left(auth("signup.confirm", FetchError.Auth.Reason.CODE_INVALID));
        }
        if (row.attempts() >= OtpCode.MAX_ATTEMPTS) {
            return Either.left(tooManyAttempts("signup.confirm"));
        }
        if (!OtpCode.verify(code, row.codeHash())) {
            return recordFailedAttempt(row);
        }
        return codes.consume(row.id(), now).flatMap(consumed -> consumed
                ? claim(current, now)
                : Either.<FetchError, User>left(
                        auth("signup.confirm", FetchError.Auth.Reason.CODE_INVALID)));
    }

    /** Counts the wrong guess; the one that reaches {@code MAX_ATTEMPTS} locks the code. */
    private Either<FetchError, User> recordFailedAttempt(ResetCode row) {
        return codes.recordAttempt(row.id()).flatMap(ignored ->
                Either.left(row.attempts() + 1 >= OtpCode.MAX_ATTEMPTS
                        ? tooManyAttempts("signup.confirm")
                        : auth("signup.confirm", FetchError.Auth.Reason.CODE_INVALID)));
    }

    private Either<FetchError, User> claim(PendingSignup current, long now) {
        return users.signUp(current.email(), current.name(), current.passwordHash())
                .flatMap(user -> sessions.write(user.id(), now).map(ignored -> user))
                .map(user -> {
                    pending.set(null);
                    return user;
                });
    }

    private long epochSeconds() {
        return clock.instant().getEpochSecond();
    }

    /** Trims and lowercases; the profile is keyed by the normalised address. */
    private static Either<FetchError, String> validEmail(String email) {
        String normalised = email == null ? "" : email.strip().toLowerCase(Locale.ROOT);
        if (normalised.isEmpty()
                || normalised.length() > MAX_EMAIL_LENGTH
                || !EMAIL_SHAPE.matcher(normalised).matches()) {
            return badInput("email", "enter a valid email address");
        }
        return Either.right(normalised);
    }

    private static Either<FetchError, String> validName(String name) {
        String trimmed = name == null ? "" : name.strip();
        if (trimmed.isEmpty()) {
            return badInput("name", "enter a name");
        }
        if (trimmed.length() > MAX_NAME_LENGTH) {
            return badInput("name", "too long");
        }
        return Either.right(trimmed);
    }

    private static boolean isSixDigits(String code) {
        return code != null && SIX_DIGITS.matcher(code.strip()).matches();
    }

    private static String body(String code) {
        return "Your Van Gogh confirmation code is " + code + ". It expires in "
                + (OtpCode.TTL_SECONDS / 60) + " minutes.";
    }

    private static <T> Either<FetchError, T> badInput(String field, String reason) {
        return Either.left(new FetchError.BadInput(field, reason));
    }

    private static FetchError.Auth auth(String op, FetchError.Auth.Reason reason) {
        return new FetchError.Auth(op, reason);
    }

    private static FetchError wrongCredentials() {
        return auth("signin", FetchError.Auth.Reason.INVALID_CREDENTIALS);
    }

    private static FetchError.Auth tooManyAttempts(String op) {
        return auth(op, FetchError.Auth.Reason.TOO_MANY_ATTEMPTS);
    }

    /** The gate's three screens; the controller maps them to page statuses. */
    public enum Kind {
        SIGNED_IN, SIGNUP, SIGNED_OUT
    }

    /** One gate answer: the screen and, when there is one, the profile behind it. */
    public record Gate(Kind kind, User user) {
    }
}
