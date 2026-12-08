package vangogh.storage;

import io.vavr.control.Either;
import io.vavr.control.Option;
import org.jooq.Record;
import vangogh.error.FetchError;
import vangogh.storage.model.ResetCode;

import static vangogh.db.Tables.PASSWORD_RESET;

/**
 * The {@code password_reset} rows. Deliberately dumb: it never generates, hashes,
 * validates or expires a code. It only makes those rules possible — issuing
 * supersedes the user's live code while keeping the spent rows for the send cap,
 * and {@link #consume}/{@link #recordAttempt} are conditional single updates so
 * single-use and the attempt count hold even if two callers race.
 */
public final class PasswordResetRepository {

    private static final long SEND_WINDOW_SECONDS = 3600L;

    private final Database database;

    public PasswordResetRepository(Database database) {
        this.database = database;
    }

    /**
     * Supersedes the user's live codes and inserts a new one in a single
     * transaction; returns the new row's id.
     *
     * <p>Superseding marks {@code consumed_at} instead of deleting, so the spent
     * rows still count toward {@link #sendsInLastHour}.
     */
    public Either<FetchError, Long> issue(long userId, String codeHash, long now, long ttlSeconds) {
        if (!isEpochSeconds(now)) {
            return badTimestamp("passwordReset.issue", now);
        }
        return Database.attempt("passwordReset.issue", () -> database.write(context -> {
            context.update(PASSWORD_RESET)
                    .set(PASSWORD_RESET.CONSUMED_AT, (int) now)
                    .where(PASSWORD_RESET.USER_ID.eq((int) userId))
                    .and(PASSWORD_RESET.CONSUMED_AT.isNull())
                    .execute();
            Integer id = context.insertInto(PASSWORD_RESET)
                    .set(PASSWORD_RESET.USER_ID, (int) userId)
                    .set(PASSWORD_RESET.CODE_HASH, codeHash)
                    .set(PASSWORD_RESET.CREATED_AT, (int) now)
                    .set(PASSWORD_RESET.EXPIRES_AT, (int) (now + ttlSeconds))
                    .set(PASSWORD_RESET.ATTEMPTS, 0)
                    .returning(PASSWORD_RESET.ID)
                    .fetchOne(PASSWORD_RESET.ID);
            if (id == null) {
                throw new IllegalStateException("password_reset insert returned no id");
            }
            return (long) id;
        }));
    }

    /**
     * The newest live code for a user. The id tie-break makes two codes issued in
     * the same second resolve deterministically.
     */
    public Either<FetchError, Option<ResetCode>> latestUnconsumed(long userId) {
        return Database.attempt("passwordReset.latestUnconsumed", () -> database.read(context ->
                Option.of(context.select(PASSWORD_RESET.ID, PASSWORD_RESET.USER_ID,
                                PASSWORD_RESET.CODE_HASH, PASSWORD_RESET.CREATED_AT,
                                PASSWORD_RESET.EXPIRES_AT, PASSWORD_RESET.ATTEMPTS,
                                PASSWORD_RESET.CONSUMED_AT)
                        .from(PASSWORD_RESET)
                        .where(PASSWORD_RESET.USER_ID.eq((int) userId))
                        .and(PASSWORD_RESET.CONSUMED_AT.isNull())
                        .orderBy(PASSWORD_RESET.CREATED_AT.desc(), PASSWORD_RESET.ID.desc())
                        .limit(1)
                        .fetchOne())
                        .map(PasswordResetRepository::toCode)));
    }

    /**
     * Spends a live code. The condition on {@code consumed_at} is the single-use
     * gate: the result says whether this call was the one that spent it, so a
     * replay can never succeed.
     */
    public Either<FetchError, Boolean> consume(long id, long now) {
        if (!isEpochSeconds(now)) {
            return badTimestamp("passwordReset.consume", now);
        }
        return Database.attempt("passwordReset.consume", () -> database.write(context ->
                context.update(PASSWORD_RESET)
                        .set(PASSWORD_RESET.CONSUMED_AT, (int) now)
                        .where(PASSWORD_RESET.ID.eq((int) id))
                        .and(PASSWORD_RESET.CONSUMED_AT.isNull())
                        .execute() > 0));
    }

    /** Counts one attempt against a live code; a spent code accepts no more. */
    public Either<FetchError, Boolean> recordAttempt(long id) {
        return Database.attempt("passwordReset.recordAttempt", () -> database.write(context ->
                context.update(PASSWORD_RESET)
                        .set(PASSWORD_RESET.ATTEMPTS, PASSWORD_RESET.ATTEMPTS.add(1))
                        .where(PASSWORD_RESET.ID.eq((int) id))
                        .and(PASSWORD_RESET.CONSUMED_AT.isNull())
                        .execute() > 0));
    }

    /** Every row issued in the last hour, spent or not — the send cap's source. */
    public Either<FetchError, Integer> sendsInLastHour(long userId, long now) {
        if (!isEpochSeconds(now)) {
            return badTimestamp("passwordReset.sendsInLastHour", now);
        }
        return Database.attempt("passwordReset.sendsInLastHour", () -> database.read(context ->
                context.fetchCount(PASSWORD_RESET,
                        PASSWORD_RESET.USER_ID.eq((int) userId)
                                .and(PASSWORD_RESET.CREATED_AT.gt(
                                        (int) (now - SEND_WINDOW_SECONDS))))));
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

    private static ResetCode toCode(Record row) {
        Integer consumedAt = row.get(PASSWORD_RESET.CONSUMED_AT);
        return new ResetCode(
                row.get(PASSWORD_RESET.ID),
                row.get(PASSWORD_RESET.USER_ID),
                row.get(PASSWORD_RESET.CODE_HASH),
                row.get(PASSWORD_RESET.CREATED_AT),
                row.get(PASSWORD_RESET.EXPIRES_AT),
                row.get(PASSWORD_RESET.ATTEMPTS),
                consumedAt == null ? null : consumedAt.longValue());
    }
}
