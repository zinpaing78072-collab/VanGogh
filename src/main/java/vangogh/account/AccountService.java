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
import java.util.Base64;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The account flow: decide which screen the gate shows, mail a six-digit code,
 * claim the one profile row when the code comes back, sign the claimed profile
 * in and out, and reset a forgotten password with a mailed code.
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

    /** The password-reset mail; the body carries the same six-digit code. */
    private static final String RESET_SUBJECT = "Your Van Gogh password reset code";

    private static final int MAX_EMAIL_LENGTH = 254;
    private static final int MAX_NAME_LENGTH = 80;
    private static final int DISPLAY_NAME_MIN = 2;
    private static final int DISPLAY_NAME_MAX = 48;
    private static final int IMAGE_MAX_BYTES = 2 * 1024 * 1024;
    private static final int VIDEO_MAX_BYTES = 8 * 1024 * 1024;

    /** RFC 5322 is far larger than this; the shape check only rejects obvious typos. */
    private static final Pattern EMAIL_SHAPE =
            Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$");

    /** Mirrors {@code USERNAME_PATTERN} in frontend/src/lib/profile.ts. */
    private static final Pattern USERNAME_SHAPE = Pattern.compile("^[A-Za-z0-9._]{3,24}$");

    private static final Pattern PHOTO_DATA =
            Pattern.compile("^data:image/[A-Za-z0-9.+-]+;base64,(.+)$", Pattern.DOTALL);
    private static final Pattern BANNER_VIDEO_DATA =
            Pattern.compile("^data:video/[A-Za-z0-9.+-]+;base64,(.+)$", Pattern.DOTALL);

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
        return sessions.read().flatMap(session -> session.fold(
                this::withoutSession,
                row -> row.remember()
                        ? withSession(row)
                        : sessions.clear().flatMap(cleared -> withoutSession())));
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
            return validEmail(email).flatMap(normalisedEmail ->
                    validName(name).flatMap(cleanName -> {
                        String username = deriveUsername(cleanName, normalisedEmail, user.id());
                        return policy.check(password).flatMap(accepted ->
                                sendSignUpCode(user.id(), normalisedEmail, cleanName,
                                        hasher.hash(accepted), username));
                    }));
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
                                current.passwordHash(), current.username(), now)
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
        return signIn(email, password, true);
    }

    /**
     * Signs the claimed profile in. {@code remember} false still opens the
     * session for this run, but marks it so the next launch clears it and asks
     * for the password again.
     */
    public Either<FetchError, Gate> signIn(String email, String password, boolean remember) {
        if (password == null || password.isBlank()) {
            return Either.left(wrongCredentials());
        }
        return users.credentials(email).flatMap(found -> found.fold(
                () -> Either.<FetchError, Gate>left(wrongCredentials()),
                credentials -> !hasher.verify(password, credentials.passwordHash())
                        ? Either.<FetchError, Gate>left(wrongCredentials())
                        : refreshAndOpen(credentials, password, remember)));
    }

    /**
     * Mails a six-digit reset code to a claimed address. An unknown or
     * unclaimed address answers the same success without sending anything, so
     * the form never says which addresses exist. The send cap and resend
     * cooldown match the signup code rules.
     */
    public Either<FetchError, Boolean> requestPasswordReset(String email) {
        return validEmail(email).flatMap(normalised -> users.credentials(normalised)
                .flatMap(found -> found.fold(
                        () -> Either.<FetchError, Boolean>right(true),
                        credentials -> {
                            long now = epochSeconds();
                            return resetSendAllowed(credentials.id(), now).flatMap(allowed ->
                                    allowed ? sendResetCode(credentials.id(), normalised, now)
                                            : Either.left(tooManyAttempts("passwordReset.send")));
                        })));
    }

    /**
     * Redeems a reset code and writes the new password. The code follows the
     * same expiry and attempt rules as signup; a valid code is consumed before
     * the hash is written, and the session is closed so an old state cannot
     * outlive the credential. A successful reset does not sign the user in.
     */
    public Either<FetchError, Boolean> confirmPasswordReset(String email, String code,
                                                            String newPassword) {
        if (code == null || !SIX_DIGITS.matcher(code.strip()).matches()) {
            return Either.left(auth("passwordReset.confirm",
                    FetchError.Auth.Reason.CODE_INVALID));
        }
        return validEmail(email).flatMap(normalised -> policy.check(newPassword)
                .flatMap(accepted -> users.credentials(normalised)
                        .flatMap(found -> found.fold(
                                () -> Either.<FetchError, Boolean>left(auth("passwordReset.confirm",
                                        FetchError.Auth.Reason.CODE_INVALID)),
                                credentials -> {
                                    long now = epochSeconds();
                                    return codes.latestUnconsumed(credentials.id())
                                            .flatMap(live -> live.fold(
                                                    () -> Either.<FetchError, Boolean>left(
                                                            auth("passwordReset.confirm",
                                                                    FetchError.Auth.Reason.CODE_INVALID)),
                                                    row -> verifyAndReset(row, code.strip(),
                                                            accepted, now)));
                                }))));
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

    /**
     * Rewrites the editable profile fields for the signed-in row. The page
     * validates first, but the same rules are enforced here so a direct bridge
     * call cannot store a malformed identity or oversized media. A missing
     * session or an unclaimed row answers {@code NOT_LOGGED_IN}.
     */
    public Either<FetchError, User> saveProfile(String name, String username, String email,
                                                String photo, String banner) {
        return sessions.read().flatMap(session -> session.fold(
                () -> Either.<FetchError, User>left(notLoggedIn()),
                active -> users.find(active.userId()).flatMap(found -> found.fold(
                        () -> Either.<FetchError, User>left(notLoggedIn()),
                        user -> user.email() == null
                                ? Either.<FetchError, User>left(notLoggedIn())
                                : validProfileName(name).flatMap(cleanName ->
                                        validProfileUsername(username).flatMap(cleanUsername ->
                                                validEmail(email).flatMap(normalisedEmail ->
                                                        validPhoto(photo).flatMap(cleanPhoto ->
                                                                validBanner(banner).flatMap(cleanBanner ->
                                                                        users.updateProfile(user.id(),
                                                                                cleanName,
                                                                                cleanUsername,
                                                                                normalisedEmail,
                                                                                cleanPhoto,
                                                                                cleanBanner))))))))));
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
    private Either<FetchError, Gate> refreshAndOpen(Credentials credentials, String password,
                                                     boolean remember) {
        Either<FetchError, User> user = hasher.needsRehash(credentials.passwordHash())
                ? users.setPassword(credentials.id(), hasher.hash(password))
                : users.local();
        return user.flatMap(found -> sessions.write(found.id(), epochSeconds(), remember)
                .map(row -> new Gate(Kind.SIGNED_IN, found)));
    }

    private Either<FetchError, Gate> withSession(SessionRow session) {
        return users.find(session.userId()).flatMap(found -> found.fold(
                () -> sessions.clear().map(cleared -> new Gate(Kind.SIGNED_OUT, null)),
                user -> Either.<FetchError, Gate>right(new Gate(Kind.SIGNED_IN, user))));
    }

    private Either<FetchError, Boolean> sendSignUpCode(long userId, String email, String name,
                                                      String passwordHash, String username) {
        long now = epochSeconds();
        return sendsAllowed(userId, now).flatMap(allowed -> allowed
                ? deliver(userId, email, name, passwordHash, username, now)
                : Either.<FetchError, Boolean>left(tooManyAttempts("signup.send")));
    }

    private Either<FetchError, Boolean> sendsAllowed(long userId, long now) {
        return codes.sendsInLastHour(userId, now)
                .map(sends -> sends < OtpCode.SEND_CAP_PER_HOUR);
    }

    /**
     * Reset sends share the hourly cap with signup rows, and a live reset code
     * cannot be re-mailed until the 60 s cooldown passes.
     */
    private Either<FetchError, Boolean> resetSendAllowed(long userId, long now) {
        return codes.latestUnconsumed(userId).flatMap(live -> live.fold(
                () -> sendsAllowed(userId, now),
                row -> now - row.createdAt() < OtpCode.RESEND_COOLDOWN_SECONDS
                        ? Either.<FetchError, Boolean>left(badInputError("resend",
                                "wait a minute before requesting another code"))
                        : sendsAllowed(userId, now)));
    }

    private Either<FetchError, Boolean> sendResetCode(long userId, String email, long now) {
        String code = OtpCode.generate(RANDOM);
        return mail.send(email, RESET_SUBJECT, resetBody(code))
                .flatMap(sent -> codes.issue(userId, OtpCode.hash(code), now,
                        OtpCode.TTL_SECONDS))
                .map(issued -> true);
    }

    private Either<FetchError, Boolean> verifyAndReset(ResetCode row, String code,
                                                       String newPassword, long now) {
        if (row.expiresAt() <= now) {
            return Either.left(auth("passwordReset.confirm",
                    FetchError.Auth.Reason.CODE_INVALID));
        }
        if (row.attempts() >= OtpCode.MAX_ATTEMPTS) {
            return Either.left(tooManyAttempts("passwordReset.confirm"));
        }
        if (!OtpCode.verify(code, row.codeHash())) {
            return codes.recordAttempt(row.id()).flatMap(ignored ->
                    Either.left(row.attempts() + 1 >= OtpCode.MAX_ATTEMPTS
                            ? tooManyAttempts("passwordReset.confirm")
                            : auth("passwordReset.confirm",
                                    FetchError.Auth.Reason.CODE_INVALID)));
        }
        return codes.consume(row.id(), now).flatMap(consumed -> consumed
                ? users.setPassword(row.userId(), hasher.hash(newPassword))
                        .flatMap(updated -> sessions.clear().map(cleared -> true))
                : Either.<FetchError, Boolean>left(auth("passwordReset.confirm",
                        FetchError.Auth.Reason.CODE_INVALID)));
    }

    /**
     * Mails the code first and issues its row only after the provider accepted
     * it, so a failed send cannot leave a code that works.
     */
    private Either<FetchError, Boolean> deliver(long userId, String email, String name,
                                                String passwordHash, String username, long now) {
        String code = OtpCode.generate(RANDOM);
        return mail.send(email, SUBJECT, body(code))
                .flatMap(sent -> codes.issue(userId, OtpCode.hash(code), now,
                        OtpCode.TTL_SECONDS))
                .map(issued -> {
                    pending.set(new PendingSignup(email, name, passwordHash, username, now));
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
        return users.signUp(current.email(), current.name(), current.passwordHash(),
                        current.username())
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

    private static Either<FetchError, String> validProfileName(String name) {
        String trimmed = name == null ? "" : name.strip();
        if (trimmed.length() < DISPLAY_NAME_MIN) {
            return badInput("name", "enter at least 2 characters");
        }
        if (trimmed.length() > DISPLAY_NAME_MAX) {
            return badInput("name", "use at most 48 characters");
        }
        return Either.right(trimmed);
    }

    private static Either<FetchError, String> validProfileUsername(String username) {
        String trimmed = username == null ? "" : username.strip();
        if (!USERNAME_SHAPE.matcher(trimmed).matches()) {
            return badInput("username", "use 3-24 letters, numbers, dots or underscores");
        }
        return Either.right(trimmed);
    }

    private static Either<FetchError, String> validPhoto(String photo) {
        if (photo == null || photo.isBlank()) {
            return Either.right(null);
        }
        String trimmed = photo.strip();
        Matcher matcher = PHOTO_DATA.matcher(trimmed);
        if (!matcher.matches()) {
            return badInput("photo", "choose an image file");
        }
        return validMediaBytes("photo", matcher.group(1), IMAGE_MAX_BYTES,
                "the image must be under 2 MB").map(valid -> trimmed);
    }

    private static Either<FetchError, String> validBanner(String banner) {
        if (banner == null || banner.isBlank()) {
            return Either.right(null);
        }
        String trimmed = banner.strip();
        Matcher image = PHOTO_DATA.matcher(trimmed);
        if (image.matches()) {
            return validMediaBytes("banner", image.group(1), IMAGE_MAX_BYTES,
                    "the image must be under 2 MB").map(valid -> trimmed);
        }
        Matcher video = BANNER_VIDEO_DATA.matcher(trimmed);
        if (video.matches()) {
            return validMediaBytes("banner", video.group(1), VIDEO_MAX_BYTES,
                    "the clip must be under 8 MB").map(valid -> trimmed);
        }
        return badInput("banner", "choose an image or video file");
    }

    private static Either<FetchError, Boolean> validMediaBytes(String field, String payload,
                                                               int maxBytes, String tooBig) {
        try {
            byte[] decoded = Base64.getDecoder().decode(payload);
            if (decoded.length == 0) {
                return badInput(field, "the file is empty");
            }
            if (decoded.length > maxBytes) {
                return badInput(field, tooBig);
            }
            return Either.right(true);
        } catch (IllegalArgumentException error) {
            return badInput(field, "the file is not valid base64");
        }
    }

    /** A valid handle derived from the name, falling back to the email local part or row id. */
    private static String deriveUsername(String name, String email, long userId) {
        String fromName = sanitizeUsername(name);
        if (fromName.length() >= 3) {
            return fromName;
        }
        int at = email == null ? -1 : email.indexOf('@');
        String local = at > 0 ? email.substring(0, at) : "";
        String fromEmail = sanitizeUsername(local);
        if (fromEmail.length() >= 3) {
            return fromEmail;
        }
        return "user" + userId;
    }

    private static String sanitizeUsername(String raw) {
        if (raw == null) {
            return "";
        }
        String cleaned = raw.strip().toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9._]+", ".")
                .replaceAll("\\.{2,}", ".")
                .replaceAll("^\\.+|\\.+$", "");
        if (cleaned.length() > 24) {
            cleaned = cleaned.substring(0, 24).replaceAll("\\.+$", "");
        }
        return cleaned.length() >= 3 ? cleaned : "";
    }

    private static FetchError notLoggedIn() {
        return auth("profile.save", FetchError.Auth.Reason.NOT_LOGGED_IN);
    }

    private static boolean isSixDigits(String code) {
        return code != null && SIX_DIGITS.matcher(code.strip()).matches();
    }

    private static String body(String code) {
        return "Your Van Gogh confirmation code is " + code + ". It expires in "
                + (OtpCode.TTL_SECONDS / 60) + " minutes.";
    }

    private static String resetBody(String code) {
        return "Your Van Gogh password reset code is " + code + ". It expires in "
                + (OtpCode.TTL_SECONDS / 60) + " minutes.";
    }

    private static FetchError badInputError(String field, String reason) {
        return new FetchError.BadInput(field, reason);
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
