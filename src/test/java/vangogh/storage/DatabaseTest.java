package vangogh.storage;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.error.FetchError;
import vangogh.storage.model.User;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

class DatabaseTest {

    @TempDir
    Path temp;

    private Path file;
    private Database database;

    @BeforeEach
    void setUp() {
        file = temp.resolve("vangogh.db");
        database = Database.open(file);
    }

    @AfterEach
    void tearDown() {
        database.close();
    }

    @Test
    void bootstrapCreatesTheSchemaAndSeedsTheLocalUser() {
        User user = new UserRepository(database).local().get();

        assertEquals(1L, user.id());
        assertEquals("local", user.name());
        assertTrue(user.createdAt() > 0);
    }

    @Test
    void reopeningTheSameFileIsIdempotent() {
        long createdAt = new UserRepository(database).local().get().createdAt();
        database.close();

        database = Database.open(file);

        assertEquals(createdAt, new UserRepository(database).local().get().createdAt());
        assertEquals(1, new UserRepository(database).local().get().id());
    }

    @Test
    void aLegacyRowDatabaseIsBaselinedNotReplayed() throws Exception {
        Path legacy = temp.resolve("legacy.db");
        MigrationFixtures.writeLegacyDatabase(legacy, 4);

        Database upgraded = Database.open(legacy);
        try {
            assertEquals(1L, new UserRepository(upgraded).local().get().id());
            Integer legacyCreatedAt = upgraded.read(context -> context
                    .fetchOne("select created_at from \"user\" where id = 1")
                    .get(0, Integer.class));
            assertEquals(1, legacyCreatedAt, "the legacy row was kept, not reseeded");
            List<String> tables = upgraded.read(context -> context
                    .fetch("select name from sqlite_master where type = 'table'")
                    .getValues("name", String.class));
            assertTrue(tables.contains("password_reset"), tables.toString());
            assertTrue(tables.contains("session"), tables.toString());
        } finally {
            upgraded.close();
        }

        try (var files = Files.list(temp)) {
            assertTrue(files.noneMatch(path -> path.getFileName().toString().endsWith(".bak")),
                    "no .bak file is written");
        }
    }

    @Test
    void aLegacyDatabaseOlderThanV4IsRefusedNotBaselined() throws Exception {
        Path legacy = temp.resolve("v1.db");
        MigrationFixtures.writeLegacyDatabase(legacy, 1);

        IllegalStateException refused = assertThrows(IllegalStateException.class,
                () -> Database.open(legacy));

        assertTrue(refused.getMessage().contains(legacy.toAbsolutePath().toString()),
                refused.getMessage());
        assertTrue(refused.getMessage().contains("schema version 1"), refused.getMessage());
        assertTrue(refused.getMessage().contains("predates v4"), refused.getMessage());
    }

    @Test
    void aLegacyDatabaseOlderThanV4IsRefusedEvenWithAHistoryTable() throws Exception {
        Path legacy = temp.resolve("v1-with-history.db");
        MigrationFixtures.writeLegacyDatabase(legacy, 1);
        try (Connection raw = DriverManager.getConnection("jdbc:sqlite:" + legacy);
             Statement statement = raw.createStatement()) {
            // The state an earlier build of this branch could leave behind:
            // a v1 file it baselined and migrated without knowing better.
            statement.execute("create table flyway_schema_history (installed_rank integer)");
            statement.execute("insert into flyway_schema_history values (1)");
        }

        IllegalStateException refused = assertThrows(IllegalStateException.class,
                () -> Database.open(legacy));

        assertTrue(refused.getMessage().contains("predates v4"), refused.getMessage());
    }

    @Test
    void aDatabaseFromANewerBuildIsRefused() throws Exception {
        Path future = temp.resolve("future.db");
        MigrationFixtures.writeLegacyDatabase(future, 5);

        IllegalStateException refused = assertThrows(IllegalStateException.class,
                () -> Database.open(future));

        assertTrue(refused.getMessage().contains("newer build"), refused.getMessage());
    }

    @Test
    void reopeningAMigratedLegacyDatabaseDoesNotBaselineAgain() throws Exception {
        Path legacy = temp.resolve("legacy-twice.db");
        MigrationFixtures.writeLegacyDatabase(legacy, 4);
        Database.open(legacy).close();

        Database reopened = Database.open(legacy);
        try {
            Integer createdAt = reopened.read(context -> context
                    .fetchOne("select created_at from \"user\" where id = 1")
                    .get(0, Integer.class));
            assertEquals(1, createdAt, "the legacy row is still the one that was kept");
            List<String> versions = reopened.read(context -> context
                    .fetch("select version from flyway_schema_history order by installed_rank")
                    .getValues("version", String.class));
            assertEquals(List.of("1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17"),
                    versions, "one baseline row, then V2 through V17");
        } finally {
            reopened.close();
        }
    }

    @Test
    void aFreshDatabaseRecordsItsMigrations() {
        List<String> versions = database.read(context -> context
                .fetch("select version from flyway_schema_history order by installed_rank")
                .getValues("version", String.class));
        assertEquals(List.of("1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17"), versions);

        List<Integer> success = database.read(context -> context
                .fetch("select success from flyway_schema_history order by installed_rank")
                .getValues("success", Integer.class));
        assertEquals(List.of(1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1), success);
    }

    @Test
    void foreignKeysAreEnforced() {
        ItemRepository items = new ItemRepository(database);
        long itemId = items.upsert(TestData.item("tmdb:1", ContentForm.MOVIE, "Heat")).get();

        var result = new SavedRepository(database).saveOrGet(999L, itemId, TestData.NOW);

        assertTrue(result.isLeft(), result.toString());
        assertInstanceOf(FetchError.Storage.class, result.getLeft());
    }

    @Test
    void parallelReadsAndWritesShareTheConnectionSafely() throws Exception {
        ItemRepository items = new ItemRepository(database);
        SavedRepository saved = new SavedRepository(database);
        long itemId = items.upsert(TestData.item("tmdb:1", ContentForm.MOVIE, "Heat")).get();

        ExecutorService pool = Executors.newFixedThreadPool(8);
        try {
            List<Future<?>> work = new ArrayList<>();
            for (int i = 0; i < 40; i++) {
                work.add(pool.submit(() -> new UserRepository(database).local().get()));
                work.add(pool.submit(() -> items.byId(itemId).get()));
            }
            work.add(pool.submit(() -> saved.saveOrGet(1L, itemId, TestData.NOW).get()));
            work.add(pool.submit(() -> saved.setNote(
                    saved.saveOrGet(1L, itemId, TestData.NOW).get(), "queued").get()));

            for (Future<?> future : work) {
                future.get(10, TimeUnit.SECONDS);
            }
        } finally {
            pool.shutdownNow();
        }

        assertEquals(1, saved.queue(1L, TestData.all()).get().size());
    }
}
