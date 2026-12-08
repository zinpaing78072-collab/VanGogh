package vangogh.account;

import io.vavr.control.Either;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.error.FetchError;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@code ~/.van-gogh/mail.conf} has one job: supply the Resend key and the
 * sender address. A missing file is a normal state (no key, default from), not
 * an exception, so the signup flow can answer "email is not configured"
 * instead of failing with a stack trace.
 */
class MailConfigTest {

    @TempDir
    Path temp;

    @Test
    void aMissingFileHasNoKeyAndTheDefaultFrom() {
        Either<FetchError, MailConfig> result = MailConfig.read(temp.resolve("absent.conf"));

        assertTrue(result.isRight(), () -> String.valueOf(result.getLeft()));
        MailConfig config = result.get();
        assertNull(config.apiKey());
        assertFalse(config.isConfigured());
        assertEquals(MailConfig.DEFAULT_FROM, config.from());
    }

    @Test
    void aCommentedFileWithABomParsesTheTwoKeys() throws Exception {
        Path file = temp.resolve("mail.conf");
        Files.write(file, ("""
                \uFEFF# Resend sender settings
                ; written by hand, so both comment markers are honoured
                apiKey = re_test_key
                from = hello@example.com
                """).getBytes(StandardCharsets.UTF_8));

        MailConfig config = MailConfig.read(file).get();

        assertTrue(config.isConfigured());
        assertEquals("re_test_key", config.apiKey());
        assertEquals("hello@example.com", config.from());
    }

    @Test
    void unknownKeysAreIgnored() throws Exception {
        Path file = temp.resolve("mail.conf");
        Files.writeString(file, "endpoint = somewhere-else\napiKey = re_test_key\n");

        MailConfig config = MailConfig.read(file).get();

        assertTrue(config.isConfigured());
        assertEquals("re_test_key", config.apiKey());
        assertEquals(MailConfig.DEFAULT_FROM, config.from());
    }

    @Test
    void aBlankFromInTheFileFallsBackToTheDefault() throws Exception {
        Path file = temp.resolve("mail.conf");
        Files.writeString(file, "apiKey = re_test_key\nfrom =    \n");

        MailConfig config = MailConfig.read(file).get();

        assertEquals(MailConfig.DEFAULT_FROM, config.from());
    }

    @Test
    void normalizedTrimsBothValues() {
        MailConfig config = new MailConfig("  re_test_key  ", "  hello@example.com  ").normalized();

        assertEquals("re_test_key", config.apiKey());
        assertEquals("hello@example.com", config.from());
    }

    @Test
    void normalizedFallsBackToTheDefaultFromWhenBlank() {
        assertEquals(MailConfig.DEFAULT_FROM, new MailConfig("re_test_key", "   ").normalized().from());
        assertEquals(MailConfig.DEFAULT_FROM, new MailConfig("re_test_key", null).normalized().from());
    }

    @Test
    void onlyANonBlankKeyCountsAsConfigured() {
        assertTrue(new MailConfig("re_test_key", MailConfig.DEFAULT_FROM).isConfigured());
        assertFalse(new MailConfig(null, MailConfig.DEFAULT_FROM).isConfigured());
        assertFalse(new MailConfig("   ", MailConfig.DEFAULT_FROM).isConfigured());
    }
}
