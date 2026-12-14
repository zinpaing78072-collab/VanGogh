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
    void anSmtpHostSelectsTheSmtpProvider() throws Exception {
        Path file = temp.resolve("mail.conf");
        Files.writeString(file, """
                smtpHost = 127.0.0.1
                smtpPort = 1025
                smtpTls = none
                from = hello@example.com
                """);

        MailConfig config = MailConfig.read(file).get().normalized();

        assertTrue(config.isSmtp());
        assertTrue(config.isConfigured());
        assertNull(config.apiKey());
        assertEquals("127.0.0.1", config.smtp().host());
        assertEquals(1025, config.smtp().port());
        assertEquals(MailConfig.Smtp.Tls.NONE, config.smtp().tls());
        assertFalse(config.smtp().hasCredentials());
    }

    @Test
    void smtpDefaultsAreSubmissionPortAndStartTls() throws Exception {
        Path file = temp.resolve("mail.conf");
        Files.writeString(file, """
                smtpHost = smtp.example.com
                """);

        MailConfig.Smtp smtp = MailConfig.read(file).get().smtp();

        assertEquals(MailConfig.DEFAULT_SMTP_PORT, smtp.port());
        assertEquals(MailConfig.Smtp.Tls.STARTTLS, smtp.tls());
    }

    @Test
    void aProviderLineCanForceSmtpWithNoHost() throws Exception {
        Path file = temp.resolve("mail.conf");
        Files.writeString(file, """
                provider = smtp
                apiKey = re_test_key
                """);

        MailConfig config = MailConfig.read(file).get();

        assertTrue(config.isSmtp());
        assertFalse(config.isConfigured());
    }

    @Test
    void aProviderLineCanForceResendPastAnSmtpHost() throws Exception {
        Path file = temp.resolve("mail.conf");
        Files.writeString(file, """
                provider = resend
                smtpHost = 127.0.0.1
                apiKey = re_test_key
                """);

        MailConfig config = MailConfig.read(file).get();

        assertFalse(config.isSmtp());
        assertTrue(config.isConfigured());
    }

    @Test
    void anUnparseablePortFallsBackToTheSubmissionPort() throws Exception {
        Path file = temp.resolve("mail.conf");
        Files.writeString(file, """
                smtpHost = 127.0.0.1
                smtpPort = not-a-port
                """);

        assertEquals(MailConfig.DEFAULT_SMTP_PORT, MailConfig.read(file).get().smtp().port());
    }

    @Test
    void aPasswordPastedWithSpacesKeepsWorking() {
        // Gmail shows an app password as "abcd efgh ijkl mnop"; pasting that
        // display form must still authenticate.
        MailConfig config = new MailConfig(null, "hello@example.com",
                new MailConfig.Smtp("smtp.gmail.com", 587, "me@gmail.com",
                        "abcd efgh ijkl mnop", MailConfig.Smtp.Tls.STARTTLS))
                .normalized();

        assertEquals("abcdefghijklmnop", config.smtp().password());
    }

    @Test
    void normalizedTrimsTheSmtpSettings() {
        MailConfig config = new MailConfig(null, "hello@example.com",
                new MailConfig.Smtp("  127.0.0.1  ", 1025, "  me  ", "  pw  ", null))
                .normalized();

        assertEquals("127.0.0.1", config.smtp().host());
        assertEquals("me", config.smtp().user());
        assertEquals("pw", config.smtp().password());
        assertEquals(MailConfig.Smtp.Tls.STARTTLS, config.smtp().tls());
        assertTrue(config.smtp().hasCredentials());
    }

    @Test
    void onlyANonBlankKeyCountsAsConfigured() {
        assertTrue(new MailConfig("re_test_key", MailConfig.DEFAULT_FROM).isConfigured());
        assertFalse(new MailConfig(null, MailConfig.DEFAULT_FROM).isConfigured());
        assertFalse(new MailConfig("   ", MailConfig.DEFAULT_FROM).isConfigured());
    }
}
