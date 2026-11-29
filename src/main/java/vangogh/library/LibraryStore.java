package vangogh.library;

import com.google.gson.Gson;

import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * The My Lists store: one SQLite file under {@code ~/.van-gogh/library.db}.
 *
 * <p>Items and list membership are separate tables. Watchlist and Favorites are
 * rows in {@code library_list}, so the same item can sit in both without
 * duplicating its row — and Favorites can feed the AI engine later by reading
 * that join alone.
 *
 * <p>Every operation opens its own short-lived connection. SQLite is local and
 * these calls are tiny; the controller only ever runs them on the UI thread,
 * while artwork prefetch uses a separate pool.
 */
public class LibraryStore {

    private static final String SEED_RESOURCE = "/library/seed.json";

    private static final String SCHEMA = """
            CREATE TABLE IF NOT EXISTS library_item (
                item_key TEXT PRIMARY KEY,
                id       TEXT NOT NULL,
                form     TEXT NOT NULL,
                title    TEXT NOT NULL,
                creator  TEXT NOT NULL,
                year     INTEGER NOT NULL,
                meta     TEXT NOT NULL,
                rating   TEXT NOT NULL,
                art_url  TEXT NOT NULL,
                overview TEXT NOT NULL,
                status   TEXT NOT NULL,
                progress INTEGER NOT NULL,
                note     TEXT NOT NULL,
                saved_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS library_list (
                item_key TEXT NOT NULL,
                list     TEXT NOT NULL,
                saved_at TEXT NOT NULL,
                PRIMARY KEY (item_key, list),
                FOREIGN KEY (item_key) REFERENCES library_item(item_key) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_library_item_saved
                ON library_item(saved_at DESC);
            """;

    private static final String SELECT_ALL = """
            SELECT i.item_key, i.id, i.form, i.title, i.creator, i.year, i.meta,
                   i.rating, i.art_url, i.overview, i.status, i.progress, i.note,
                   i.saved_at,
                   EXISTS (SELECT 1 FROM library_list l
                           WHERE l.item_key = i.item_key AND l.list = 'watchlist') AS watchlist,
                   EXISTS (SELECT 1 FROM library_list l
                           WHERE l.item_key = i.item_key AND l.list = 'favorites') AS favorites
            FROM library_item i
            ORDER BY i.saved_at DESC, i.title COLLATE NOCASE
            """;

    private static final String UPSERT = """
            INSERT INTO library_item
                (item_key, id, form, title, creator, year, meta, rating, art_url,
                 overview, status, progress, note, saved_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(item_key) DO UPDATE SET
                id = excluded.id,
                form = excluded.form,
                title = excluded.title,
                creator = excluded.creator,
                year = excluded.year,
                meta = excluded.meta,
                rating = excluded.rating,
                art_url = excluded.art_url,
                overview = excluded.overview,
                status = excluded.status,
                progress = excluded.progress,
                note = excluded.note,
                saved_at = excluded.saved_at
            """;

    private final String jdbcUrl;

    /** The app's store: {@code ~/.van-gogh/library.db}, seeded on first run. */
    public LibraryStore() {
        this(defaultPath(), true);
    }

    public LibraryStore(Path dbPath) {
        this(dbPath, true);
    }

    public LibraryStore(Path dbPath, boolean seed) {
        this.jdbcUrl = "jdbc:sqlite:" + dbPath.toAbsolutePath();
        ensureParent(dbPath);
        ensureSchema();
        if (seed) {
            seedIfEmpty();
        }
    }

    public static Path defaultPath() {
        return Path.of(System.getProperty("user.home"), ".van-gogh", "library.db");
    }

    /** Newest save first; the queue's default order. */
    public List<LibraryItem> loadAll() {
        try (Connection connection = connect();
             PreparedStatement statement = connection.prepareStatement(SELECT_ALL);
             ResultSet rows = statement.executeQuery()) {
            List<LibraryItem> items = new ArrayList<>();
            while (rows.next()) {
                items.add(new LibraryItem(
                        rows.getString("id"),
                        rows.getString("form"),
                        rows.getString("title"),
                        rows.getString("creator"),
                        rows.getInt("year"),
                        rows.getString("meta"),
                        rows.getString("rating"),
                        rows.getString("art_url"),
                        rows.getString("overview"),
                        rows.getInt("watchlist") != 0,
                        rows.getInt("favorites") != 0,
                        rows.getString("status"),
                        rows.getInt("progress"),
                        rows.getString("note"),
                        rows.getString("saved_at")));
            }
            return items;
        } catch (SQLException e) {
            throw new IllegalStateException("Could not read My Lists: " + e.getMessage(), e);
        }
    }

    /**
     * Insert or replace one item and rewrite its list membership. The row is
     * never duplicated: {@code item_key} is {@code form:id}.
     */
    public void save(LibraryItem item) {
        String key = item.key();
        String savedAt = item.savedAt().isBlank() ? Instant.now().toString() : item.savedAt();
        try (Connection connection = connect()) {
            connection.setAutoCommit(false);
            try {
                try (PreparedStatement statement = connection.prepareStatement(UPSERT)) {
                    statement.setString(1, key);
                    statement.setString(2, item.id());
                    statement.setString(3, item.form());
                    statement.setString(4, item.title());
                    statement.setString(5, item.creator());
                    statement.setInt(6, item.year());
                    statement.setString(7, item.meta());
                    statement.setString(8, item.rating());
                    statement.setString(9, item.artUrl());
                    statement.setString(10, item.overview());
                    statement.setString(11, item.status());
                    statement.setInt(12, item.progress());
                    statement.setString(13, item.note());
                    statement.setString(14, savedAt);
                    statement.executeUpdate();
                }
                try (PreparedStatement delete = connection.prepareStatement(
                        "DELETE FROM library_list WHERE item_key = ?")) {
                    delete.setString(1, key);
                    delete.executeUpdate();
                }
                insertList(connection, key, "watchlist", item.watchlist(), savedAt);
                insertList(connection, key, "favorites", item.favorite(), savedAt);
                connection.commit();
            } catch (SQLException e) {
                connection.rollback();
                throw e;
            }
        } catch (SQLException e) {
            throw new IllegalStateException("Could not save to My Lists: " + e.getMessage(), e);
        }
    }

    public void remove(String key) {
        try (Connection connection = connect();
             PreparedStatement statement = connection.prepareStatement(
                     "DELETE FROM library_item WHERE item_key = ?")) {
            statement.setString(1, key);
            statement.executeUpdate();
        } catch (SQLException e) {
            throw new IllegalStateException("Could not remove from My Lists: " + e.getMessage(), e);
        }
    }

    public boolean isEmpty() {
        try (Connection connection = connect();
             Statement statement = connection.createStatement();
             ResultSet rows = statement.executeQuery("SELECT COUNT(*) FROM library_item")) {
            return !rows.next() || rows.getInt(1) == 0;
        } catch (SQLException e) {
            throw new IllegalStateException("Could not count My Lists: " + e.getMessage(), e);
        }
    }

    // ---------------------------------------------------------------- setup

    private void ensureSchema() {
        try (Connection connection = connect();
             Statement statement = connection.createStatement()) {
            for (String sql : SCHEMA.split(";")) {
                if (!sql.isBlank()) {
                    statement.execute(sql);
                }
            }
        } catch (SQLException e) {
            throw new IllegalStateException("Could not open the My Lists database: " + e.getMessage(), e);
        }
    }

    /**
     * First run only: the sample library ships as a classpath resource, so the
     * queue has real rows (and real source ids) the first time the page opens.
     * An existing library is never overwritten.
     */
    private void seedIfEmpty() {
        if (!isEmpty()) {
            return;
        }
        LibraryItem[] seed = readSeed();
        if (seed == null) {
            return;
        }
        for (LibraryItem item : seed) {
            if (item != null && !item.id().isBlank()) {
                save(item);
            }
        }
    }

    private static LibraryItem[] readSeed() {
        try (InputStream stream = LibraryStore.class.getResourceAsStream(SEED_RESOURCE)) {
            if (stream == null) {
                return null;
            }
            try (InputStreamReader reader = new InputStreamReader(stream, StandardCharsets.UTF_8)) {
                return new Gson().fromJson(reader, LibraryItem[].class);
            }
        } catch (Exception e) {
            throw new IllegalStateException("Could not read the My Lists sample data: " + e.getMessage(), e);
        }
    }

    private void insertList(Connection connection, String key, String list,
                            boolean present, String savedAt) throws SQLException {
        if (!present) {
            return;
        }
        try (PreparedStatement statement = connection.prepareStatement(
                "INSERT INTO library_list (item_key, list, saved_at) VALUES (?, ?, ?)")) {
            statement.setString(1, key);
            statement.setString(2, list);
            statement.setString(3, savedAt);
            statement.executeUpdate();
        }
    }

    private Connection connect() throws SQLException {
        Connection connection = DriverManager.getConnection(jdbcUrl);
        try (Statement statement = connection.createStatement()) {
            statement.execute("PRAGMA foreign_keys = ON");
        }
        return connection;
    }

    private static void ensureParent(Path dbPath) {
        try {
            Path parent = dbPath.toAbsolutePath().getParent();
            if (parent != null) {
                Files.createDirectories(parent);
            }
        } catch (Exception e) {
            throw new IllegalStateException("Could not create the My Lists folder: " + e.getMessage(), e);
        }
    }
}
