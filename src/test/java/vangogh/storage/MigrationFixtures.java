package vangogh.storage;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.Statement;

import static org.junit.jupiter.api.Assertions.assertNotNull;

/**
 * Builds a pre-Flyway database from the V1 baseline, the way the app shipped it.
 *
 * <p>One home for the classpath read and the comment-stripping splitter, so the
 * migration tests and {@link DatabaseTest} cannot drift apart.
 */
final class MigrationFixtures {

    private MigrationFixtures() {
    }

    static String baselineSql() throws Exception {
        try (InputStream stream =
                     MigrationFixtures.class.getResourceAsStream("/db/migration/V1__baseline.sql")) {
            assertNotNull(stream, "V1__baseline.sql is on the test classpath");
            return new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        }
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
