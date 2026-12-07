package vangogh.storage;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.error.FetchError;
import vangogh.storage.model.User;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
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
        try (Connection raw = DriverManager.getConnection("jdbc:sqlite:" + legacy);
             Statement statement = raw.createStatement()) {
            executeScript(raw, baselineSql());
            statement.execute(
                    "INSERT INTO \"user\" (id, name, created_at) VALUES (1, 'local', 1)");
            statement.execute("PRAGMA user_version = 4");
        }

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
    void aFreshDatabaseRecordsItsMigrations() {
        List<String> versions = database.read(context -> context
                .fetch("select version from flyway_schema_history order by installed_rank")
                .getValues("version", String.class));
        assertEquals(List.of("1", "2"), versions);

        List<Integer> success = database.read(context -> context
                .fetch("select success from flyway_schema_history order by installed_rank")
                .getValues("success", Integer.class));
        assertEquals(List.of(1, 1), success);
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

    // ------------------------------------------------ legacy fixture helpers

    private static String baselineSql() throws Exception {
        try (InputStream stream =
                     DatabaseTest.class.getResourceAsStream("/db/migration/V1__baseline.sql")) {
            assertNotNull(stream, "V1__baseline.sql is on the test classpath");
            return new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    private static void executeScript(Connection connection, String script) throws Exception {
        String withoutComments = script.lines()
                .map(String::strip)
                .filter(line -> !line.startsWith("--"))
                .reduce("", (left, right) -> left + right + "\n");
        try (Statement statement = connection.createStatement()) {
            for (String sql : withoutComments.split(";")) {
                if (!sql.isBlank()) {
                    statement.execute(sql);
                }
            }
        }
    }
}
