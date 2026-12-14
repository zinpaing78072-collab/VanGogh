package vangogh.account;

import io.vavr.control.Either;
import org.junit.jupiter.api.Test;
import vangogh.error.FetchError;

import java.io.IOException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The SMTP sender against a loopback server: the message actually goes over
 * the wire, and a dead server is a value, not a throw.
 */
class SmtpEmailSenderTest {

    @Test
    void sendsTheMessageThroughTheConfiguredServer() throws Exception {
        try (FakeSmtpServer server = new FakeSmtpServer()) {
            MailConfig config = config("127.0.0.1", server.port());

            Either<FetchError, Boolean> result = new SmtpEmailSender(config).send(
                    "vincent@example.com",
                    "Your Van Gogh confirmation code",
                    "Your Van Gogh confirmation code is 123456.");

            assertTrue(result.isRight(), () -> String.valueOf(result.getLeft()));
            String message = server.awaitMessage();
            assertTrue(message.contains("MAIL FROM:<hello@example.com>"), message);
            assertTrue(message.contains("RCPT TO:<vincent@example.com>"), message);
            assertTrue(message.contains("Subject: Your Van Gogh confirmation code"), message);
            assertTrue(message.contains("123456"), message);
        }
    }

    @Test
    void aMissingHostIsTheSameSetupErrorAsTheHttpSender() {
        MailConfig config = new MailConfig(null, MailConfig.DEFAULT_FROM,
                new MailConfig.Smtp("   ", 1025, null, null, MailConfig.Smtp.Tls.NONE));

        Either<FetchError, Boolean> result = new SmtpEmailSender(config)
                .send("vincent@example.com", "subject", "body");

        FetchError.Auth error = assertInstanceOf(FetchError.Auth.class, result.getLeft());
        assertEquals(FetchError.Auth.Reason.EMAIL_NOT_CONFIGURED, error.reason());
    }

    @Test
    void aRefusedConnectionIsATransportError() throws IOException {
        int closedPort;
        try (java.net.ServerSocket probe = new java.net.ServerSocket(0)) {
            closedPort = probe.getLocalPort();
        }

        Either<FetchError, Boolean> result =
                new SmtpEmailSender(config("127.0.0.1", closedPort))
                        .send("vincent@example.com", "subject", "body");

        assertInstanceOf(FetchError.Transport.class, result.getLeft());
    }

    private static MailConfig config(String host, int port) {
        return new MailConfig(null, "hello@example.com",
                new MailConfig.Smtp(host, port, null, null, MailConfig.Smtp.Tls.NONE));
    }
}
