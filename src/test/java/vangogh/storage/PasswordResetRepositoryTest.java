package vangogh.storage;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.storage.model.ResetCode;

import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;
import static vangogh.db.Tables.PASSWORD_RESET;
import static vangogh.db.Tables.USER;

class PasswordResetRepositoryTest {

    private static final long NOW = 1_700_000_000L;
    private static final long TTL = 600L;

    @TempDir
    Path temp;

    private Database database;
    private PasswordResetRepository resets;

    @BeforeEach
    void setUp() {
        database = Database.open(temp.resolve("vangogh.db"));
        resets = new PasswordResetRepository(database);
    }

    @AfterEach
    void tearDown() {
        database.close();
    }

    @Test
    void issueStoresALiveCodeWithTheRightExpiry() {
        long id = resets.issue(1L, "hash-one", NOW, TTL).get();

        ResetCode code = resets.latestUnconsumed(1L).get().get();

        assertEquals(id, code.id());
        assertEquals(1L, code.userId());
        assertEquals("hash-one", code.codeHash());
        assertEquals(NOW, code.createdAt());
        assertEquals(NOW + TTL, code.expiresAt());
        assertEquals(0, code.attempts());
        assertNull(code.consumedAt());
    }

    @Test
    void issuingASecondCodeSupersedesTheFirstButBothStillCount() {
        long first = resets.issue(1L, "hash-one", NOW, TTL).get();
        long second = resets.issue(1L, "hash-two", NOW + 30, TTL).get();

        assertEquals(NOW + 30, consumedAt(first).longValue());
        ResetCode latest = resets.latestUnconsumed(1L).get().get();
        assertEquals(second, latest.id());
        assertEquals("hash-two", latest.codeHash());
        assertEquals(2, resets.sendsInLastHour(1L, NOW + 30).get().intValue());
    }

    @Test
    void latestUnconsumedIsNoneOnceTheCodeIsSpent() {
        long id = resets.issue(1L, "hash-one", NOW, TTL).get();

        assertTrue(resets.consume(id, NOW + 60).get());
        assertTrue(resets.latestUnconsumed(1L).get().isEmpty());
    }

    @Test
    void consumeSpendsACodeExactlyOnceAndKeepsTheFirstTimestamp() {
        long id = resets.issue(1L, "hash-one", NOW, TTL).get();

        assertTrue(resets.consume(id, NOW + 60).get());
        assertFalse(resets.consume(id, NOW + 120).get(), "a spent code cannot be spent again");
        assertEquals(NOW + 60, consumedAt(id).longValue());
    }

    @Test
    void recordAttemptCountsUpToFiveAndStopsOnAConsumedCode() {
        long id = resets.issue(1L, "hash-one", NOW, TTL).get();

        for (int attempt = 1; attempt <= 5; attempt++) {
            assertTrue(resets.recordAttempt(id).get(), "attempt " + attempt + " is counted");
        }
        assertEquals(5, attempts(id));

        assertTrue(resets.consume(id, NOW + 60).get());
        assertFalse(resets.recordAttempt(id).get(), "a consumed code accepts no more attempts");
        assertEquals(5, attempts(id));
    }

    @Test
    void sendsInLastHourCountsOnlyRowsInsideTheWindow() {
        resets.issue(1L, "hash-one", NOW, TTL).get();

        assertEquals(1, resets.sendsInLastHour(1L, NOW + 3_599).get().intValue());
        assertEquals(0, resets.sendsInLastHour(1L, NOW + 3_600).get().intValue(),
                "the window is strictly greater than now - 3600");
    }

    @Test
    void aMillisecondTimestampIsRejectedNotTruncated() {
        long millis = NOW * 1_000L;

        assertRejectedTimestamp(resets.issue(1L, "hash-one", millis, TTL));
        assertRejectedTimestamp(resets.consume(1L, millis));
        assertRejectedTimestamp(resets.sendsInLastHour(1L, millis));
        assertEquals(0, resets.sendsInLastHour(1L, NOW).get().intValue(),
                "nothing was written");
    }

    private static void assertRejectedTimestamp(
            io.vavr.control.Either<vangogh.error.FetchError, ?> result) {
        var storage = assertInstanceOf(vangogh.error.FetchError.Storage.class, result.getLeft());
        assertTrue(storage.cause().getMessage().contains("epoch seconds"),
                storage.cause().getMessage());
    }

    @Test
    void rowsDisappearWithTheirUser() {
        long userId = 2L;
        database.write(context -> context.insertInto(USER)
                .set(USER.ID, (int) userId)
                .set(USER.NAME, "guest")
                .set(USER.CREATED_AT, (int) NOW)
                .execute());
        resets.issue(userId, "hash-one", NOW, TTL).get();
        assertTrue(resets.latestUnconsumed(userId).get().isDefined());

        database.write(context -> context.deleteFrom(USER)
                .where(USER.ID.eq((int) userId))
                .execute());

        assertTrue(resets.latestUnconsumed(userId).get().isEmpty());
        assertEquals(0, resets.sendsInLastHour(userId, NOW).get().intValue());
    }

    // --------------------------------------------------------------- helpers

    private Long consumedAt(long id) {
        Integer value = database.read(context -> context.select(PASSWORD_RESET.CONSUMED_AT)
                .from(PASSWORD_RESET)
                .where(PASSWORD_RESET.ID.eq((int) id))
                .fetchOne(PASSWORD_RESET.CONSUMED_AT));
        return value == null ? null : value.longValue();
    }

    private int attempts(long id) {
        return database.read(context -> context.select(PASSWORD_RESET.ATTEMPTS)
                .from(PASSWORD_RESET)
                .where(PASSWORD_RESET.ID.eq((int) id))
                .fetchOne(PASSWORD_RESET.ATTEMPTS));
    }
}
