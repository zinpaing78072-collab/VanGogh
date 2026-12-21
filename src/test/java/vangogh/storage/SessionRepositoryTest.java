package vangogh.storage;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.error.FetchError;
import vangogh.storage.model.SessionRow;

import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;
import static vangogh.db.Tables.SESSION;
import static vangogh.db.Tables.USER;

class SessionRepositoryTest {

    private static final long NOW = 1_700_000_000L;

    @TempDir
    Path temp;

    private Database database;
    private SessionRepository sessions;

    @BeforeEach
    void setUp() {
        database = Database.open(temp.resolve("vangogh.db"));
        sessions = new SessionRepository(database);
    }

    @AfterEach
    void tearDown() {
        database.close();
    }

    @Test
    void absentSessionIsNone() {
        assertTrue(sessions.read().get().isEmpty(), "no row means logged out");
    }

    @Test
    void writeThenReadReturnsTheStoredRow() {
        SessionRow written = sessions.write(Database.LOCAL_USER_ID, NOW).get();

        SessionRow row = sessions.read().get().get();
        assertEquals(new SessionRow(Database.LOCAL_USER_ID, NOW), written);
        assertEquals(written, row);
    }

    @Test
    void aSecondWriteReplacesTheFirst() {
        long guest = 2L;
        insertUser(guest);
        sessions.write(guest, NOW).get();

        sessions.write(Database.LOCAL_USER_ID, NOW + 60).get();

        assertEquals(new SessionRow(Database.LOCAL_USER_ID, NOW + 60),
                sessions.read().get().get());
        assertEquals(1, sessionCount(), "the table never holds more than one row");
    }

    @Test
    void anUnrememberedWriteReadsBackNotRemembered() {
        SessionRow written = sessions.write(Database.LOCAL_USER_ID, NOW, false).get();

        assertFalse(written.remember());
        assertFalse(sessions.read().get().get().remember());
        assertTrue(sessions.write(Database.LOCAL_USER_ID, NOW, true).get().remember(),
                "a later remembered write replaces the flag");
    }

    @Test
    void clearRemovesTheRowAndARepeatStillSucceeds() {
        sessions.write(Database.LOCAL_USER_ID, NOW).get();

        assertTrue(sessions.clear().get());
        assertTrue(sessions.read().get().isEmpty());
        assertTrue(sessions.clear().get(), "clearing a cleared session is still fine");
    }

    @Test
    void theSessionDisappearsWithItsUser() {
        long guest = 2L;
        insertUser(guest);
        sessions.write(guest, NOW).get();
        assertTrue(sessions.read().get().isDefined());

        database.write(context -> context.deleteFrom(USER)
                .where(USER.ID.eq((int) guest))
                .execute());

        assertTrue(sessions.read().get().isEmpty());
    }

    @Test
    void anUnknownUserIsAStorageErrorAndWritesNothing() {
        var result = sessions.write(999L, NOW);

        var storage = assertInstanceOf(FetchError.Storage.class, result.getLeft());
        assertNotNull(storage.cause(), "the foreign-key failure is the cause");
        assertTrue(sessions.read().get().isEmpty());
        assertEquals(0, sessionCount());
    }

    @Test
    void aMillisecondTimestampIsRejectedAndWritesNothing() {
        var result = sessions.write(Database.LOCAL_USER_ID, NOW * 1_000L);

        var storage = assertInstanceOf(FetchError.Storage.class, result.getLeft());
        assertTrue(storage.cause().getMessage().contains("epoch seconds"),
                storage.cause().getMessage());
        assertTrue(sessions.read().get().isEmpty());
        assertEquals(0, sessionCount(), "the rejected write never reached the table");
    }

    // --------------------------------------------------------------- helpers

    private void insertUser(long id) {
        database.write(context -> context.insertInto(USER)
                .set(USER.ID, (int) id)
                .set(USER.NAME, "guest")
                .set(USER.CREATED_AT, (int) NOW)
                .execute());
    }

    private int sessionCount() {
        return database.read(context -> context.fetchCount(SESSION));
    }
}
