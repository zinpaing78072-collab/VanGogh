package vangogh.storage;

import io.vavr.control.Either;
import io.vavr.control.Option;
import org.jooq.Condition;
import org.jooq.DSLContext;
import org.jooq.Record;
import vangogh.error.FetchError;
import vangogh.storage.model.Credentials;
import vangogh.storage.model.User;

import java.time.Instant;
import java.util.Locale;

import static vangogh.db.Tables.USER;

/**
 * The identity row. One profile per machine: {@code id = 1} is seeded unclaimed
 * ({@code email IS NULL}) and {@link #signUp} claims it exactly once, so every
 * later account operation addresses {@link Database#LOCAL_USER_ID}.
 */
public final class UserRepository {

    private final Database database;

    public UserRepository(Database database) {
        this.database = database;
    }

    public Either<FetchError, User> local() {
        return find(Database.LOCAL_USER_ID).flatMap(found -> found.isEmpty()
                ? Either.<FetchError, User>left(new FetchError.Storage(
                        "user.local", new IllegalStateException("local user row is missing")))
                : Either.<FetchError, User>right(found.get()));
    }

    public Either<FetchError, Option<User>> find(long id) {
        return Database.attempt("user.find", () -> database.read(context ->
                userWhere(context, USER.ID.eq((int) id))));
    }

    /** Trims and lowercases the address; a blank or unknown one is {@code none()}. */
    public Either<FetchError, Option<User>> byEmail(String email) {
        return normalise(email).fold(
                () -> Either.<FetchError, Option<User>>right(Option.none()),
                normalised -> Database.attempt("user.byEmail", () -> database.read(context ->
                        userWhere(context, USER.EMAIL.eq(normalised)))));
    }

    /**
     * Claims the seeded row with {@code email}, {@code name}, {@code passwordHash}
     * and {@code username}. The one profile per machine means a row that is
     * already claimed can only be a duplicate: {@code Auth EMAIL_TAKEN}.
     */
    public Either<FetchError, User> signUp(String email, String name, String passwordHash,
                                           String username) {
        Option<String> normalised = normalise(email);
        if (normalised.isEmpty()) {
            return Either.left(new FetchError.BadInput("email", "email is blank"));
        }
        if (name == null || name.isBlank()) {
            return Either.left(new FetchError.BadInput("name", "name is blank"));
        }
        if (username == null || username.isBlank()) {
            return Either.left(new FetchError.BadInput("username", "username is blank"));
        }
        if (passwordHash == null || passwordHash.isBlank()) {
            return Either.left(new FetchError.BadInput("password", "password hash is blank"));
        }
        return claim(normalised.get(), name, passwordHash, username.strip());
    }

    /** The stored hash for a normalised email; {@code none()} when unclaimed or unknown. */
    public Either<FetchError, Option<Credentials>> credentials(String email) {
        return normalise(email).fold(
                () -> Either.<FetchError, Option<Credentials>>right(Option.none()),
                normalised -> Database.attempt("user.credentials", () -> database.read(context ->
                        Option.of(context.select(USER.ID, USER.EMAIL, USER.PASSWORD_HASH)
                                        .from(USER)
                                        .where(USER.EMAIL.eq(normalised))
                                        .fetchOne())
                                .map(row -> new Credentials(
                                        row.get(USER.ID),
                                        row.get(USER.EMAIL),
                                        row.get(USER.PASSWORD_HASH))))));
    }

    public Either<FetchError, User> setDisplayName(long id, String name) {
        if (name == null || name.isBlank()) {
            return Either.left(new FetchError.BadInput("name", "name is blank"));
        }
        return Database.attempt("user.setDisplayName", () -> database.write(context -> {
            requireUpdate(context.update(USER)
                    .set(USER.NAME, name)
                    .where(USER.ID.eq((int) id))
                    .execute(), id);
            return requireUser(context, id);
        }));
    }

    /**
     * Rewrites the editable profile fields. The account service validates the
     * values with the page's rules before calling; the repository still refuses
     * blank required fields so a direct caller cannot erase the identity.
     */
    public Either<FetchError, User> updateProfile(long id, String name, String username,
                                                  String email, String photo, String banner) {
        Option<String> normalised = normalise(email);
        if (name == null || name.isBlank()) {
            return Either.left(new FetchError.BadInput("name", "name is blank"));
        }
        if (username == null || username.isBlank()) {
            return Either.left(new FetchError.BadInput("username", "username is blank"));
        }
        if (normalised.isEmpty()) {
            return Either.left(new FetchError.BadInput("email", "email is blank"));
        }
        return Database.attempt("user.updateProfile", () -> database.write(context -> {
            requireUpdate(context.update(USER)
                    .set(USER.NAME, name)
                    .set(USER.USERNAME, username)
                    .set(USER.EMAIL, normalised.get())
                    .set(USER.PHOTO, photo)
                    .set(USER.BANNER, banner)
                    .where(USER.ID.eq((int) id))
                    .execute(), id);
            return requireUser(context, id);
        }));
    }

    public Either<FetchError, User> setPassword(long id, String passwordHash) {
        if (passwordHash == null || passwordHash.isBlank()) {
            return Either.left(new FetchError.BadInput("password", "password hash is blank"));
        }
        return Database.attempt("user.setPassword", () -> database.write(context -> {
            requireUpdate(context.update(USER)
                    .set(USER.PASSWORD_HASH, passwordHash)
                    .where(USER.ID.eq((int) id))
                    .execute(), id);
            return requireUser(context, id);
        }));
    }

    /** Ensures the seeded row exists; idempotent, and never clears a claim. */
    public Either<FetchError, User> ensureLocal() {
        return Database.attempt("user.ensureLocal", () -> database.write(context -> {
            context.insertInto(USER)
                    .set(USER.ID, (int) Database.LOCAL_USER_ID)
                    .set(USER.NAME, "local")
                    .set(USER.CREATED_AT, (int) Instant.now().getEpochSecond())
                    .onConflict(USER.ID)
                    .doNothing()
                    .execute();
            return requireUser(context, Database.LOCAL_USER_ID);
        }));
    }

    // --------------------------------------------------------------- helpers

    private Either<FetchError, User> claim(String email, String name, String passwordHash,
                                           String username) {
        Either<FetchError, Option<User>> claimed = Database.attempt(
                "user.signUp", () -> database.write(context -> {
                    int changed = context.update(USER)
                            .set(USER.EMAIL, email)
                            .set(USER.PASSWORD_HASH, passwordHash)
                            .set(USER.NAME, name)
                            .set(USER.USERNAME, username)
                            .where(USER.ID.eq((int) Database.LOCAL_USER_ID))
                            .and(USER.EMAIL.isNull())
                            .execute();
                    return changed == 0
                            ? Option.<User>none()
                            : Option.some(requireUser(context, Database.LOCAL_USER_ID));
                }));
        return claimed.flatMap(user -> user.isEmpty()
                ? Either.<FetchError, User>left(new FetchError.Auth(
                        "user.signUp", FetchError.Auth.Reason.EMAIL_TAKEN))
                : Either.<FetchError, User>right(user.get()));
    }

    /** Trims, then lowercases with {@code Locale.ROOT}; blank or null has no value. */
    private static Option<String> normalise(String email) {
        return Option.of(email)
                .map(String::trim)
                .filter(trimmed -> !trimmed.isEmpty())
                .map(trimmed -> trimmed.toLowerCase(Locale.ROOT));
    }

    private static Option<User> userWhere(DSLContext context, Condition condition) {
        return Option.of(context.select(USER.ID, USER.NAME, USER.EMAIL, USER.CREATED_AT,
                        USER.USERNAME, USER.PHOTO, USER.BANNER)
                        .from(USER)
                        .where(condition)
                        .fetchOne())
                .map(UserRepository::toUser);
    }

    private static User requireUser(DSLContext context, long id) {
        return userWhere(context, USER.ID.eq((int) id))
                .getOrElseThrow(() -> new IllegalStateException("user row " + id + " is missing"));
    }

    private static void requireUpdate(int changed, long id) {
        if (changed == 0) {
            throw new IllegalStateException("user row " + id + " is missing");
        }
    }

    private static User toUser(Record row) {
        return new User(
                row.get(USER.ID),
                row.get(USER.NAME),
                row.get(USER.EMAIL),
                row.get(USER.CREATED_AT),
                row.get(USER.USERNAME),
                row.get(USER.PHOTO),
                row.get(USER.BANNER));
    }
}
