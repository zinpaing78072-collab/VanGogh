package vangogh.storage;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.error.FetchError;
import vangogh.storage.model.User;

import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;
import static vangogh.db.Tables.USER;

class UserRepositoryTest {

    private static final String HASH = "$argon2id$stored";

    @TempDir
    Path temp;

    private Database database;
    private UserRepository users;

    @BeforeEach
    void setUp() {
        database = Database.open(temp.resolve("vangogh.db"));
        users = new UserRepository(database);
    }

    @AfterEach
    void tearDown() {
        database.close();
    }

    @Test
    void aFreshDatabaseHasNoEmail() {
        User local = users.local().get();

        assertEquals(1L, local.id());
        assertEquals("local", local.name());
        assertNull(local.email());
    }

    @Test
    void signUpClaimsTheSeededRowAndKeepsExistingData() {
        long itemId = new ItemRepository(database)
                .upsert(TestData.item("tmdb:1", ContentForm.MOVIE, "Heat")).get();
        long savedId = new SavedRepository(database)
                .saveOrGet(1L, itemId, TestData.NOW).get();

        User claimed = users.signUp("Person@Example.COM ", "Person", HASH).get();

        assertEquals(1L, claimed.id());
        assertEquals("Person", claimed.name());
        assertEquals("person@example.com", claimed.email());
        assertEquals("person@example.com", users.local().get().email());

        var queue = new SavedRepository(database).queue(1L, TestData.all()).get();
        assertEquals(1, queue.size());
        assertEquals(1L, queue.head().userId());
        assertEquals(savedId, queue.head().savedId());
    }

    @Test
    void aSecondSignUpIsEmailTakenAndDoesNotOverwrite() {
        users.signUp("person@example.com", "Person", HASH).get();

        var second = users.signUp("other@example.com", "Other", "$argon2id$other");

        var auth = assertInstanceOf(FetchError.Auth.class, second.getLeft());
        assertEquals(FetchError.Auth.Reason.EMAIL_TAKEN, auth.reason());
        assertEquals("person@example.com", users.local().get().email());
        assertEquals("Person", users.local().get().name());
        assertEquals(HASH, users.credentials("person@example.com").get().get().passwordHash());
    }

    @Test
    void aBlankSignUpEmailIsBadInput() {
        var result = users.signUp("   ", "Person", HASH);

        var bad = assertInstanceOf(FetchError.BadInput.class, result.getLeft());
        assertEquals("email", bad.field());
        assertNull(users.local().get().email());
        assertTrue(users.credentials("person@example.com").get().isEmpty());
    }

    @Test
    void byEmailIgnoresCaseAndSurroundingWhitespace() {
        users.signUp("person@example.com", "Person", HASH).get();

        assertEquals("person@example.com",
                users.byEmail("  PERSON@Example.Com\t").get().get().email());
        assertEquals(1L, users.byEmail("Person@example.com").get().get().id());
        assertTrue(users.byEmail("stranger@example.com").get().isEmpty());
        assertTrue(users.byEmail("   ").get().isEmpty());
    }

    @Test
    void credentialsReturnsTheStoredHashForANormalisedEmail() {
        assertTrue(users.credentials("person@example.com").get().isEmpty(),
                "unclaimed row has no credentials");

        users.signUp("person@example.com", "Person", HASH).get();

        var stored = users.credentials("  PERSON@example.com ").get().get();
        assertEquals(1L, stored.id());
        assertEquals("person@example.com", stored.email());
        assertEquals(HASH, stored.passwordHash());
        assertTrue(users.credentials("stranger@example.com").get().isEmpty());
    }

    @Test
    void aBlankOrNullSignUpNameIsBadInput() {
        for (String name : new String[]{"   ", null}) {
            var result = users.signUp("person@example.com", name, HASH);

            var bad = assertInstanceOf(FetchError.BadInput.class, result.getLeft());
            assertEquals("name", bad.field());
        }
        assertEquals("local", users.local().get().name(), "the seeded name is untouched");
        assertNull(users.local().get().email(), "the row was not claimed");
    }

    @Test
    void aSignUpWithoutAHashIsBadInput() {
        for (String hash : new String[]{null, "   "}) {
            var result = users.signUp("person@example.com", "Person", hash);

            var bad = assertInstanceOf(FetchError.BadInput.class, result.getLeft());
            assertEquals("password", bad.field());
            assertNull(users.local().get().email());
        }
    }

    @Test
    void setPasswordWithoutAHashIsBadInput() {
        users.signUp("person@example.com", "Person", HASH).get();

        for (String hash : new String[]{null, "   "}) {
            var result = users.setPassword(1L, hash);

            var bad = assertInstanceOf(FetchError.BadInput.class, result.getLeft());
            assertEquals("password", bad.field());
        }
        assertEquals(HASH, users.credentials("person@example.com").get().get().passwordHash());
    }

    @Test
    void byEmailOnAClosedDatabaseIsStorage() {
        database.close();

        assertInstanceOf(FetchError.Storage.class, users.byEmail("person@example.com").getLeft());
    }

    @Test
    void setDisplayNameAndSetPasswordUpdateTheClaimedRow() {
        users.signUp("person@example.com", "Person", HASH).get();

        User renamed = users.setDisplayName(1L, "Renamed").get();
        assertEquals("Renamed", renamed.name());
        assertEquals("person@example.com", renamed.email());

        User repassword = users.setPassword(1L, "$argon2id$new").get();
        assertEquals("Renamed", repassword.name());
        assertEquals("$argon2id$new", users.credentials("person@example.com").get().get().passwordHash());
    }

    @Test
    void aBlankDisplayNameIsBadInput() {
        users.signUp("person@example.com", "Person", HASH).get();

        var result = users.setDisplayName(1L, "   ");

        var bad = assertInstanceOf(FetchError.BadInput.class, result.getLeft());
        assertEquals("name", bad.field());
        assertEquals("Person", users.local().get().name());
    }

    @Test
    void updatesOnAMissingRowAreStorage() {
        assertInstanceOf(FetchError.Storage.class, users.setDisplayName(2L, "Ghost").getLeft());
        assertInstanceOf(FetchError.Storage.class, users.setPassword(2L, HASH).getLeft());
    }

    @Test
    void ensureLocalAfterAClaimKeepsTheClaim() {
        users.signUp("Person@Example.com ", "Person", HASH).get();

        User ensured = users.ensureLocal().get();

        assertEquals("person@example.com", ensured.email());
        assertEquals("Person", ensured.name());
        assertEquals("person@example.com", users.local().get().email());
    }

    @Test
    void localIsStorageWhenTheSeededRowIsMissing() {
        database.write(context -> context.deleteFrom(USER).where(USER.ID.eq(1)).execute());

        assertInstanceOf(FetchError.Storage.class, users.local().getLeft());
    }
}
