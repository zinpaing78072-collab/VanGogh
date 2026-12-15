package vangogh.storage;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;

import static org.junit.jupiter.api.Assertions.assertNotNull;

/**
 * Builds a pre-Flyway database from the V1 baseline, the way the app shipped it.
 *
 * <p>One home for the classpath read, the comment-stripping splitter and the
 * fixture itself, so {@link DatabaseTest} and {@link MigrationTest} cannot drift
 * apart.
 */
final class MigrationFixtures {

    private MigrationFixtures() {
    }

    /** A pre-Flyway file: V1's tables, one local row, and {@code user_version}. */
    static void writeLegacyDatabase(Path file, int version) throws Exception {
        try (Connection raw = DriverManager.getConnection("jdbc:sqlite:" + file);
             Statement statement = raw.createStatement()) {
            executeScript(raw, baselineSql());
            statement.execute(
                    "INSERT INTO \"user\" (id, name, created_at) VALUES (1, 'local', 1)");
            statement.execute("PRAGMA user_version = " + version);
        }
    }

    /** The only place the classpath is read; everything else goes through here. */
    static byte[] baselineBytes() throws Exception {
        try (InputStream stream =
                     MigrationFixtures.class.getResourceAsStream("/db/migration/V1__baseline.sql")) {
            assertNotNull(stream, "V1__baseline.sql is on the test classpath");
            return stream.readAllBytes();
        }
    }

    static String baselineSql() throws Exception {
        return new String(baselineBytes(), StandardCharsets.UTF_8);
    }

    /**
     * Lowercase hex SHA-256 of the committed V1, pinned by {@link MigrationTest}.
     * Line endings are normalized because a Windows checkout rewrites the file
     * to CRLF; Flyway's own checksum is line-based, so this does not weaken the
     * "V1 is frozen" guard.
     */
    static String baselineSha256() throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256")
                .digest(baselineSql().replace("\r\n", "\n").getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder(digest.length * 2);
        for (byte b : digest) {
            hex.append(Character.forDigit((b >> 4) & 0xf, 16))
                    .append(Character.forDigit(b & 0xf, 16));
        }
        return hex.toString();
    }

    static void executeScript(Connection connection, String script) throws Exception {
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
