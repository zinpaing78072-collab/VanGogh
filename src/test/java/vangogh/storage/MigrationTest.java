package vangogh.storage;

import org.flywaydb.core.Flyway;
import org.jooq.impl.DSL;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.storage.model.LocalBook;
import vangogh.storage.model.LocalSong;
import vangogh.storage.model.User;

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
            "collection", "collection_item", "local_song", "local_artist",
            "local_album", "local_genre", "local_folder", "local_author",
            "local_game", "local_game_launch", "local_book", "local_movie",
            "local_movie_episode", "local_movie_poster", "password_reset",
            "session", "create_root");

    @TempDir
    Path temp;

    @Test
    void v1BaselineIsFrozen() throws Exception {
        assertEquals(
                "c8ceb112dffd9c2bf23b0a33d19d3e5e6ac32116f2a9e3eeb764f8e28ede6351",
                MigrationFixtures.baselineSha256(),
                "V1__baseline.sql is frozen — add V3__<name>.sql instead of editing V1.");
    }

    @Test
    void aFreshDatabaseAndALegacyDatabaseHaveIdenticalColumns() throws Exception {
        Path freshFile = temp.resolve("fresh.db");
        Path legacyFile = temp.resolve("legacy.db");
        MigrationFixtures.writeLegacyDatabase(legacyFile, 4);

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
        MigrationFixtures.writeLegacyDatabase(legacyFile, 4);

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

    @Test
    void v13BackfillsLegacySongTagsIntoLookupTables() throws Exception {
        Path legacyFile = temp.resolve("legacy-v12.db");
        Flyway.configure()
                .dataSource("jdbc:sqlite:" + legacyFile, null, null)
                .locations("classpath:db/migration")
                .target("12")
                .load()
                .migrate();
        try (Connection raw = DriverManager.getConnection("jdbc:sqlite:" + legacyFile);
             Statement statement = raw.createStatement()) {
            statement.execute(
                    "insert into \"user\" (id, name, created_at) values (1, 'local', 1)");
            statement.execute(
                    "insert into local_song (user_id, uri, title, artist, album, album_artist,"
                            + " genre, year, duration_ms, track_no, folder, tags_read_at)"
                            + " values (1, '/music/rock/one.mp3', 'One', 'Artist', 'Album',"
                            + " 'Artist', 'Rock', 1999, 1000, 1, '/music/rock', 50)");
            statement.execute(
                    "insert into local_song (user_id, uri, title, artist, album, album_artist,"
                            + " genre, year, duration_ms, track_no, folder, tags_read_at)"
                            + " values (1, '/music/rock/two.mp3', 'Two', 'Artist', 'Album',"
                            + " 'Artist', 'Rock', 1999, 2000, 2, '/music/rock', 50)");
            statement.execute(
                    "insert into local_song (user_id, uri, title, artist, album, album_artist,"
                            + " genre, year, duration_ms, track_no, folder, tags_read_at)"
                            + " values (1, '/music/jazz/three.mp3', 'Three', 'Other', 'Album',"
                            + " 'Other', 'Jazz', 2000, 3000, 3, '/music/jazz', 50)");
            statement.execute("insert into local_song (user_id, uri) values (1, '/music/raw/four.mp3')");
        }

        try (Database migrated = Database.open(legacyFile)) {
            io.vavr.collection.List<LocalSong> rows =
                    new LocalSongRepository(migrated).list(1L).get();
            assertEquals(4, rows.size(), "every legacy song survives the rebuild");
            LocalSong one = rows.find(row -> row.uri().equals("/music/rock/one.mp3")).get();
            assertEquals("One", one.title());
            assertEquals("Artist", one.artist());
            assertEquals("Album", one.album());
            assertEquals("Artist", one.albumArtist());
            assertEquals("Rock", one.genre());
            assertEquals(1999, one.year());
            assertEquals(1000, one.durationMs());
            assertEquals(1, one.trackNo());
            assertEquals("/music/rock", one.folder());
            assertEquals(50L, one.tagsReadAt());

            LocalSong raw = rows.find(row -> row.uri().equals("/music/raw/four.mp3")).get();
            assertNull(raw.artist());
            assertNull(raw.album());
            assertEquals(0L, raw.tagsReadAt());

            assertEquals(4, count(migrated, "local_song"));
            assertEquals(2, count(migrated, "local_artist"));
            assertEquals(2, count(migrated, "local_album"));
            assertEquals(2, count(migrated, "local_genre"));
            assertEquals(2, count(migrated, "local_folder"));
        }
    }

    @Test
    void v14BackfillsLegacyBookAuthorAndFolderIntoLookupTables() throws Exception {
        Path legacyFile = temp.resolve("legacy-v13.db");
        Flyway.configure()
                .dataSource("jdbc:sqlite:" + legacyFile, null, null)
                .locations("classpath:db/migration")
                .target("13")
                .load()
                .migrate();
        try (Connection raw = DriverManager.getConnection("jdbc:sqlite:" + legacyFile);
             Statement statement = raw.createStatement()) {
            statement.execute(
                    "insert into \"user\" (id, name, created_at) values (1, 'local', 1)");
            statement.execute(
                    "insert into local_book (user_id, book_key, title, author, year,"
                            + " cover_url, folder, file, added_at)"
                            + " values (1, 'file:/books/a/one.pdf', 'One', 'Jane Austen',"
                            + " 1813, '', '/books/a', '/books/a/one.pdf', 10)");
            statement.execute(
                    "insert into local_book (user_id, book_key, title, author, year,"
                            + " cover_url, folder, file, added_at, last_read_at, last_page,"
                            + " page_count, progress)"
                            + " values (1, 'file:/books/a/two.pdf', 'Two', 'Jane Austen',"
                            + " 1815, '', '/books/a', '/books/a/two.pdf', 20, 99, 7, 20, 0.35)");
            statement.execute(
                    "insert into local_book (user_id, book_key, title, author, year,"
                            + " cover_url, folder, file, added_at)"
                            + " values (1, 'openlibrary:OL1W', 'Three', 'Other Author',"
                            + " 2001, 'cover.jpg', NULL, NULL, 30)");
            statement.execute(
                    "insert into local_book (user_id, book_key, title, author, year,"
                            + " cover_url, folder, file, added_at)"
                            + " values (1, 'openlibrary:OL2W', 'Four', '',"
                            + " 0, '', NULL, NULL, 40)");
        }

        try (Database migrated = Database.open(legacyFile)) {
            io.vavr.collection.List<LocalBook> rows =
                    new LocalBookRepository(migrated).list(1L).get();
            assertEquals(4, rows.size(), "every legacy book survives the rebuild");
            LocalBook one = rows.find(row -> row.key().equals("file:/books/a/one.pdf")).get();
            assertEquals("One", one.title());
            assertEquals("Jane Austen", one.author());
            assertEquals("/books/a", one.folder());
            assertEquals("/books/a/one.pdf", one.file());
            assertEquals(10L, one.addedAt());

            LocalBook two = rows.find(row -> row.key().equals("file:/books/a/two.pdf")).get();
            assertEquals("Jane Austen", two.author());
            assertEquals(99L, two.lastReadAt());
            assertEquals(7, two.lastPage());
            assertEquals(20, two.pageCount());
            assertEquals(0.35, two.progress(), 0.0001);
            assertEquals(20L, two.addedAt());

            LocalBook three = rows.find(row -> row.key().equals("openlibrary:OL1W")).get();
            assertEquals("Other Author", three.author());
            assertEquals("cover.jpg", three.coverUrl());
            assertNull(three.folder());
            assertNull(three.file());

            LocalBook four = rows.find(row -> row.key().equals("openlibrary:OL2W")).get();
            assertEquals("", four.author());
            assertNull(four.folder());

            assertEquals(2, count(migrated, "local_author"));
            assertEquals(1, count(migrated, "local_folder"));
        }
    }

    @Test
    void v15BackfillsUsernameForAClaimedLegacyRow() throws Exception {
        Path legacyFile = temp.resolve("legacy-v14.db");
        Flyway.configure()
                .dataSource("jdbc:sqlite:" + legacyFile, null, null)
                .locations("classpath:db/migration")
                .target("14")
                .load()
                .migrate();
        try (Connection raw = DriverManager.getConnection("jdbc:sqlite:" + legacyFile);
             Statement statement = raw.createStatement()) {
            statement.execute(
                    "insert into \"user\" (id, name, email, password_hash, created_at)"
                            + " values (1, 'Person', 'person@example.com', 'hash', 1)");
        }

        try (Database migrated = Database.open(legacyFile)) {
            User user = new UserRepository(migrated).local().get();
            assertEquals("user1", user.username(), "a claimed row gets a stable fallback handle");
            assertNull(user.photo());
            assertNull(user.banner());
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
        assertEquals(List.of("email", "password_hash", "username", "photo", "banner"),
                names.subList(names.size() - 5, names.size()),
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
