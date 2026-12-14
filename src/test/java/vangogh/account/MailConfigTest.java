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
 * {@code ~/.van-gogh/mail.conf} has one job: name the SMTP server and the
 * sender address. A missing file is a normal state (no server, so the gate says
 * "email is not configured"), not an exception.
 */
class MailConfigTest {

    @TempDir
    Path temp;

    @Test
    void aMissingFileHasNoServerAndNoSender() {
        Either<FetchError, MailConfig> result = MailConfig.read(temp.resolve("absent.conf"));

        assertTrue(result.isRight(), () -> String.valueOf(result.getLeft()));
        MailConfig config = result.get();
        assertNull(config.host());
        assertNull(config.from());
        assertFalse(config.isConfigured());
    }

    @Test
    void aCommentedFileWithABomParsesTheSmtpKeys() throws Exception {
        Path file = temp.resolve("mail.conf");
        Files.write(file, ("""
                \uFEFF# SMTP sender settings
                ; written by hand, so both comment markers are honoured
                smtpHost = smtp.example.com
                smtpPort = 2465
                smtpUser = me@example.com
                smtpPassword = abcd efgh ijkl mnop
                from = hello@example.com
                """).getBytes(StandardCharsets.UTF_8));

        MailConfig config = MailConfig.read(file).get().normalized();

        assertTrue(config.isConfigured());
        assertEquals("smtp.example.com", config.host());
        assertEquals(2465, config.smtp().port());
        assertEquals("me@example.com", config.smtp().user());
        assertEquals("abcdefghijklmnop", config.smtp().password());
        assertEquals("hello@example.com", config.from());
    }

    @Test
    void anApiKeyAloneNoLongerConfiguresAnything() throws Exception {
        Path file = temp.resolve("mail.conf");
        Files.writeString(file, "provider = resend\napiKey = re_test_key\n");

        MailConfig config = MailConfig.read(file).get().normalized();

        assertFalse(config.isConfigured(), "there is no HTTP sender to feed");
        assertNull(config.host());
    }

    @Test
    void aBlankFromFallsBackToTheSmtpUser() throws Exception {
        Path file = temp.resolve("mail.conf");
        Files.writeString(file, """
                smtpHost = smtp.example.com
                smtpUser = me@example.com
                from =
                """);

        MailConfig config = MailConfig.read(file).get().normalized();

        assertEquals("me@example.com", config.from());
    }

    @Test
    void aHostWithoutASenderOrUserIsNotConfigured() throws Exception {
        Path file = temp.resolve("mail.conf");
        Files.writeString(file, "smtpHost = smtp.example.com\n");

        MailConfig config = MailConfig.read(file).get().normalized();

        assertNull(config.from(), "no from and no user leaves no sender");
        assertFalse(config.isConfigured());
    }

    @Test
    void normalizedTrimsHostUserAndSender() {
        MailConfig config = new MailConfig("  hello@example.com  ",
                new MailConfig.Smtp("  smtp.example.com  ", 587, "  me  ", "  pw  ", null))
                .normalized();

        assertEquals("smtp.example.com", config.host());
        assertEquals("me", config.smtp().user());
        assertEquals("pw", config.smtp().password());
        assertEquals("hello@example.com", config.from());
        assertEquals(MailConfig.Smtp.Tls.STARTTLS, config.smtp().tls());
        assertTrue(config.smtp().hasCredentials());
    }

    @Test
    void smtpDefaultsAreTheSubmissionPortAndStartTls() throws Exception {
        Path file = temp.resolve("mail.conf");
        Files.writeString(file, "smtpHost = smtp.example.com\nfrom = hello@example.com\n");

        MailConfig.Smtp smtp = MailConfig.read(file).get().smtp();

        assertEquals(MailConfig.DEFAULT_SMTP_PORT, smtp.port());
        assertEquals(MailConfig.Smtp.Tls.STARTTLS, smtp.tls());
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
    void everyTlsSpellingSelectsTheRightMode() throws Exception {
        assertEquals(MailConfig.Smtp.Tls.NONE, tls("none"));
        assertEquals(MailConfig.Smtp.Tls.NONE, tls("off"));
        assertEquals(MailConfig.Smtp.Tls.SSL, tls("ssl"));
        assertEquals(MailConfig.Smtp.Tls.SSL, tls("smtps"));
        assertEquals(MailConfig.Smtp.Tls.STARTTLS, tls("starttls"));
        assertEquals(MailConfig.Smtp.Tls.STARTTLS, tls("whatever"));
    }

    @Test
    void aPasswordPastedWithSpacesKeepsWorking() {
        // Gmail shows an app password as "abcd efgh ijkl mnop"; pasting that
        // display form must still authenticate.
        MailConfig config = new MailConfig(null,
                new MailConfig.Smtp("smtp.gmail.com", 587, "me@gmail.com",
                        "abcd efgh ijkl mnop", MailConfig.Smtp.Tls.STARTTLS))
                .normalized();

        assertEquals("abcdefghijklmnop", config.smtp().password());
    }

    @Test
    void noneReportsItselfUnconfigured() {
        MailConfig config = MailConfig.none();

        assertNull(config.host());
        assertNull(config.from());
        assertNull(config.smtp());
        assertFalse(config.isConfigured());
    }

    private MailConfig.Smtp.Tls tls(String value) throws Exception {
        Path file = temp.resolve("tls-" + value + ".conf");
        Files.writeString(file, "smtpHost = 127.0.0.1\nsmtpTls = " + value + "\n");
        return MailConfig.read(file).get().smtp().tls();
    }
}
