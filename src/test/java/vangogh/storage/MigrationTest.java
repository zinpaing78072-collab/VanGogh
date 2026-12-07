package vangogh.storage;

import org.jooq.impl.DSL;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Proves the two ways into the schema converge: a fresh database built by
 * replaying V1 + V2, and a pre-Flyway database baselined at V1 and migrated to
 * V2. SQLite's {@code ALTER TABLE ADD COLUMN} appends, so a mismatch in column
 * order would make the two files disagree on {@code insert ... values} and on
 * jOOQ's generated record order.
 */
class MigrationTest {

    private static final List<String> DOMAIN_TABLES = List.of(
            "user", "item", "saved", "search", "search_item",
            "collection", "collection_item", "local_song", "password_reset", "session");

    @TempDir
    Path temp;

    @Test
    void v1BaselineIsFrozen() throws Exception {
        assertEquals(
                "9816884403c218e458cf1040014d5df5708786598512e374f93a122575cb8f02",
                MigrationFixtures.baselineSha256(),
                "V1__baseline.sql is frozen — add V3__<name>.sql instead of editing V1.");
    }

    @Test
    void aFreshDatabaseAndALegacyDatabaseHaveIdenticalColumns() throws Exception {
        Path freshFile = temp.resolve("fresh.db");
        Path legacyFile = temp.resolve("legacy.db");
        writeLegacyDatabase(legacyFile);

        try (Database fresh = Database.open(freshFile);
             Database legacy = Database.open(legacyFile)) {
            Map<String, List<Column>> freshSchema = schema(freshFile);
            Map<String, List<Column>> legacySchema = schema(legacyFile);

            assertEquals(Set.copyOf(DOMAIN_TABLES), freshSchema.keySet(),
                    "fresh: " + freshSchema.keySet());
            assertEquals(freshSchema.keySet(), legacySchema.keySet(),
                    "legacy: " + legacySchema.keySet());

            for (String table : DOMAIN_TABLES) {
                assertEquals(freshSchema.get(table), legacySchema.get(table),
                        "column order differs in " + table);
            }

            assertUserColumnsEndWithTheAccountColumns(freshSchema.get("user"), "fresh");
            assertUserColumnsEndWithTheAccountColumns(legacySchema.get("user"), "legacy");
        }
    }

    @Test
    void aLegacySeededRowSurvivesTheMigration() throws Exception {
        Path legacyFile = temp.resolve("legacy.db");
        writeLegacyDatabase(legacyFile);

        try (Database legacy = Database.open(legacyFile);
             Connection raw = DriverManager.getConnection("jdbc:sqlite:" + legacyFile)) {
            try (Statement statement = raw.createStatement();
                 ResultSet row = statement.executeQuery(
                         "select id, name, created_at from \"user\" where id = 1")) {
                assertTrue(row.next(), "the legacy row is still there");
                assertEquals(1, row.getInt("id"));
                assertEquals("local", row.getString("name"));
                assertEquals(1, row.getInt("created_at"), "the legacy row was kept, not reseeded");
            }
            assertEquals(0, count(legacy, "session"), "no session is seeded");
        }
    }

    // ------------------------------------------------------------ legacy side

    /** A pre-Flyway file: V1's tables, one local row, and a user_version. */
    private static void writeLegacyDatabase(Path file) throws Exception {
        try (Connection raw = DriverManager.getConnection("jdbc:sqlite:" + file);
             Statement statement = raw.createStatement()) {
            MigrationFixtures.executeScript(raw);
            statement.execute(
                    "INSERT INTO \"user\" (id, name, created_at) VALUES (1, 'local', 1)");
            statement.execute("PRAGMA user_version = 4");
        }
    }

    // ------------------------------------------------------------- schema dump

    private static Map<String, List<Column>> schema(Path file) throws Exception {
        try (Connection raw = DriverManager.getConnection("jdbc:sqlite:" + file)) {
            Map<String, List<Column>> schema = new LinkedHashMap<>();
            for (String table : tables(raw)) {
                schema.put(table, columns(raw, table));
            }
            return schema;
        }
    }

    private static List<String> tables(Connection connection) throws Exception {
        try (Statement statement = connection.createStatement();
             ResultSet rows = statement.executeQuery(
                     "select name from sqlite_master where type = 'table'"
                             + " and name not like 'sqlite_%'"
                             + " and name <> 'flyway_schema_history'"
                             + " order by name")) {
            List<String> tables = new ArrayList<>();
            while (rows.next()) {
                tables.add(rows.getString(1));
            }
            return tables;
        }
    }

    /** {@code cid} order, every field SQLite reports, so order is part of the proof. */
    private static List<Column> columns(Connection connection, String table) throws Exception {
        try (Statement statement = connection.createStatement();
             ResultSet rows = statement.executeQuery("pragma table_info(" + table + ")")) {
            List<Column> columns = new ArrayList<>();
            while (rows.next()) {
                columns.add(new Column(
                        rows.getInt("cid"),
                        rows.getString("name"),
                        rows.getString("type"),
                        rows.getInt("notnull") == 1,
                        rows.getString("dflt_value"),
                        rows.getInt("pk")));
            }
            return columns;
        }
    }

    private static void assertUserColumnsEndWithTheAccountColumns(List<Column> user, String side) {
        List<String> names = user.stream().map(Column::name).toList();
        assertEquals(List.of("email", "password_hash"),
                names.subList(names.size() - 2, names.size()),
                side + " user columns: " + names);
    }

    private static int count(Database database, String table) {
        return database.read(context -> context
                .selectCount().from(DSL.table(table)).fetchOne(0, Integer.class));
    }

    private record Column(int cid, String name, String type, boolean notNull,
                          String defaultValue, int primaryKey) {
    }
}
