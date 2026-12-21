package vangogh.storage;

import io.vavr.control.Either;
import io.vavr.control.Option;
import org.jooq.DSLContext;
import org.jooq.Record;
import vangogh.error.FetchError;
import vangogh.storage.model.SessionRow;

import static vangogh.db.Tables.SESSION;

/**
 * The single {@code session} row: present means logged in, absent means logged
 * out. Three operations, each one statement — the table's
 * {@code CHECK (id = 1)} is what keeps it a switch rather than a history.
 */
public final class SessionRepository {

    private static final int SESSION_ID = 1;

    private final Database database;

    public SessionRepository(Database database) {
        this.database = database;
    }

    /** The one stored row; {@code none()} means logged out. */
    public Either<FetchError, Option<SessionRow>> read() {
        return Database.attempt("session.read", () -> database.read(context ->
                Option.of(context.select(SESSION.ID, SESSION.USER_ID, SESSION.CREATED_AT,
                                SESSION.REMEMBER)
                                .from(SESSION)
                                .where(SESSION.ID.eq(SESSION_ID))
                                .fetchOne())
                        .map(SessionRepository::toRow)));
    }

    /**
     * Opens the session for {@code userId}, replacing any previous row, and
     * returns the stored row. An unknown user fails the foreign key and maps to
     * {@link FetchError.Storage} like any other constraint.
     */
    public Either<FetchError, SessionRow> write(long userId, long now) {
        return write(userId, now, true);
    }

    /**
     * Opens the session for {@code userId}, replacing any previous row, and
     * returns the stored row. {@code remember} is false for a sign-in that
     * asked not to be kept: the row still serves this run, and the next launch
     * clears it and asks again.
     */
    public Either<FetchError, SessionRow> write(long userId, long now, boolean remember) {
        if (!isEpochSeconds(now)) {
            return badTimestamp("session.write", now);
        }
        int flag = remember ? 1 : 0;
        return Database.attempt("session.write", () -> database.write(context -> {
            context.insertInto(SESSION)
                    .set(SESSION.ID, SESSION_ID)
                    .set(SESSION.USER_ID, (int) userId)
                    .set(SESSION.CREATED_AT, (int) now)
                    .set(SESSION.REMEMBER, flag)
                    .onConflict(SESSION.ID)
                    .doUpdate()
                    .set(SESSION.USER_ID, (int) userId)
                    .set(SESSION.CREATED_AT, (int) now)
                    .set(SESSION.REMEMBER, flag)
                    .execute();
            return requireRow(context);
        }));
    }

    /** Ends the session; {@code true} whether or not one was open. */
    public Either<FetchError, Boolean> clear() {
        return Database.attempt("session.clear", () -> database.write(context -> {
            context.deleteFrom(SESSION)
                    .where(SESSION.ID.eq(SESSION_ID))
                    .execute();
            return true;
        }));
    }

    // --------------------------------------------------------------- helpers

    /**
     * The columns are INTEGER seconds, so a millisecond value would be truncated
     * into a plausible-looking wrong second. Refuse it instead.
     */
    private static boolean isEpochSeconds(long now) {
        return now >= 0 && now <= Integer.MAX_VALUE;
    }

    private static <T> Either<FetchError, T> badTimestamp(String op, long now) {
        return Either.left(new FetchError.Storage(op, new IllegalArgumentException(
                "now must be epoch seconds, got " + now)));
    }

    private static SessionRow requireRow(DSLContext context) {
        return Option.of(context.select(SESSION.USER_ID, SESSION.CREATED_AT, SESSION.REMEMBER)
                        .from(SESSION)
                        .where(SESSION.ID.eq(SESSION_ID))
                        .fetchOne())
                .map(SessionRepository::toRow)
                .getOrElseThrow(() -> new IllegalStateException("session row is missing"));
    }

    private static SessionRow toRow(Record row) {
        return new SessionRow(
                row.get(SESSION.USER_ID),
                row.get(SESSION.CREATED_AT),
                row.get(SESSION.REMEMBER) != 0);
    }
}
