package vangogh.storage;

import io.vavr.control.Either;
import io.vavr.control.Try;
import org.flywaydb.core.Flyway;
import org.jooq.DSLContext;
import org.jooq.SQLDialect;
import org.jooq.impl.DSL;
import vangogh.error.FetchError;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.Instant;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Function;
import java.util.function.Supplier;

import static vangogh.db.Tables.USER;

/**
 * The SQLite file, its one connection, and the schema bootstrap.
 *
 * <p>SQLite's JDBC connection is not thread-safe, so <em>every</em> access —
 * reads included — goes through {@link #read} / {@link #write}, both of which
 * take the same lock. A single-user desktop app does not notice; if read
 * parallelism is ever needed, a read pool can be added behind this seam without
 * changing any repository.
 *
 * <p>Flyway owns the schema. The migrations under {@code db/migration} are the
 * only DDL and {@code flyway_schema_history} is the only version record, so a
 * new file is built by replaying V1 and V2 while an existing one is brought
 * forward in place.
 *
 * <p>A file written before Flyway existed is recognised by
 * {@code PRAGMA user_version >= 1} with no history table. It is baselined at
 * version 1, the schema it already has, so V1 is not replayed over its tables;
 * V2 onward then applies normally. {@code user_version} is read for that
 * decision and never written.
 */
public final class Database implements AutoCloseable {

    static final long LOCAL_USER_ID = 1L;

    private final Connection connection;
    private final DSLContext dsl;
    private final ReentrantLock lock = new ReentrantLock();

    private Database(Connection connection) {
        this.connection = connection;
        this.dsl = DSL.using(connection, SQLDialect.SQLITE);
    }

    /** The app's database: {@code ~/.van-gogh/vangogh.db}. */
    public static Path defaultPath() {
        return Path.of(System.getProperty("user.home"), ".van-gogh", "vangogh.db");
    }

    public static Database open() {
        return open(defaultPath());
    }

    /** Opens (creating if needed) the database at {@code file}. */
    public static Database open(Path file) {
        Path target = file.toAbsolutePath();
        Connection connection = null;
        try {
            Path parent = target.getParent();
            if (parent != null) {
                Files.createDirectories(parent);
            }
            connection = DriverManager.getConnection("jdbc:sqlite:" + target);
            Database database = new Database(connection);
            database.applyPragmas();

            Flyway flyway = Flyway.configure()
                    .dataSource("jdbc:sqlite:" + target, null, null)
                    .locations("classpath:db/migration")
                    .load();
            if (database.isLegacyWithoutHistory()) {
                flyway.baseline();
            }
            flyway.migrate();

            // Flyway may have used its own short-lived connection.
            database.applyPragmas();
            database.seedLocalUser();
            return database;
        } catch (Exception error) {
            closeQuietly(connection);
            throw new IllegalStateException(
                    "cannot open database " + target + ": " + error.getMessage(), error);
        }
    }

    /** Reads through the shared connection, serialized with writers. */
    public <T> T read(Function<? super DSLContext, ? extends T> work) {
        lock.lock();
        try {
            return work.apply(dsl);
        } finally {
            lock.unlock();
        }
    }

    /** Runs {@code work} in one transaction and hands it a transaction-bound context. */
    public <T> T write(Function<? super DSLContext, ? extends T> work) {
        lock.lock();
        try {
            return dsl.transactionResult(configuration ->
                    work.apply(DSL.using(configuration)));
        } finally {
            lock.unlock();
        }
    }

    /** Maps a throwing repository body onto the shared error vocabulary. */
    static <T> Either<FetchError, T> attempt(String op, Supplier<T> body) {
        return Try.of(body::get)
                .toEither()
                .mapLeft(error -> (FetchError) new FetchError.Storage(op, error));
    }

    @Override
    public void close() {
        lock.lock();
        try {
            try (Statement statement = connection.createStatement()) {
                statement.execute("PRAGMA wal_checkpoint(TRUNCATE)");
            }
            connection.close();
        } catch (Exception ignored) {
            // Closing is best-effort; the process is ending or the file is gone.
        } finally {
            lock.unlock();
        }
    }

    // ------------------------------------------------------------- bootstrap

    private void applyPragmas() throws Exception {
        try (Statement statement = connection.createStatement()) {
            statement.execute("PRAGMA foreign_keys = ON");
            statement.execute("PRAGMA journal_mode = WAL");
            statement.execute("PRAGMA busy_timeout = 5000");
        }
    }

    /** A pre-Flyway file: it has a schema version but no history table. */
    private boolean isLegacyWithoutHistory() throws Exception {
        if (userVersion() < 1) {
            return false;
        }
        try (Statement statement = connection.createStatement();
             ResultSet rows = statement.executeQuery(
                     "select count(*) from sqlite_master"
                             + " where type = 'table' and name = 'flyway_schema_history'")) {
            return rows.next() && rows.getInt(1) == 0;
        }
    }

    private int userVersion() throws Exception {
        try (Statement statement = connection.createStatement();
             ResultSet rows = statement.executeQuery("PRAGMA user_version")) {
            return rows.next() ? rows.getInt(1) : 0;
        }
    }

    private void seedLocalUser() {
        dsl.insertInto(USER)
                .set(USER.ID, (int) LOCAL_USER_ID)
                .set(USER.NAME, "local")
                .set(USER.CREATED_AT, (int) Instant.now().getEpochSecond())
                .onConflict(USER.ID)
                .doNothing()
                .execute();
    }

    private static void closeQuietly(Connection connection) {
        if (connection != null) {
            try {
                connection.close();
            } catch (Exception ignored) {
                // Already failing to open; nothing useful to do.
            }
        }
    }
}
