package vangogh.account;

import io.vavr.control.Either;
import jakarta.mail.Authenticator;
import jakarta.mail.Message;
import jakarta.mail.MessagingException;
import jakarta.mail.PasswordAuthentication;
import jakarta.mail.Session;
import jakarta.mail.Transport;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import vangogh.error.FetchError;

import java.util.Properties;

/**
 * Sends one plain-text email through an SMTP server: a local sink such as
 * Mailpit, or any provider that offers SMTP. The signup flow only knows
 * {@link EmailSender}; this is one implementation behind that seam.
 *
 * <p>Every expected failure is a value: a missing host or sender is
 * {@code EMAIL_NOT_CONFIGURED} (the gate renders the setup line), and a refused
 * connection, bad credentials or a rejected recipient is a
 * {@link FetchError.Transport} carrying the mail library's own reply — Gmail's
 * `535 5.7.8 Username and Password not accepted` arrives here intact.
 *
 * <p>{@link Transport#send} blocks, so callers must run it on the account IO
 * thread; the controller already does.
 */
public final class SmtpEmailSender implements EmailSender {

    private static final String CONNECT_TIMEOUT_MS = "10000";
    private static final String READ_TIMEOUT_MS = "20000";
    private static final String WRITE_TIMEOUT_MS = "20000";

    private final MailConfig config;

    public SmtpEmailSender(MailConfig config) {
        this.config = config;
    }

    @Override
    public Either<FetchError, Boolean> send(String to, String subject, String body) {
        MailConfig mail = config.normalized();
        MailConfig.Smtp smtp = mail.smtp();
        if (smtp == null || smtp.host() == null || smtp.host().isBlank()) {
            return Either.left(new FetchError.Auth(
                    "mail.send", FetchError.Auth.Reason.EMAIL_NOT_CONFIGURED));
        }

        try {
            MimeMessage message = new MimeMessage(session(smtp));
            message.setFrom(new InternetAddress(mail.from()));
            message.setRecipients(Message.RecipientType.TO, InternetAddress.parse(to));
            message.setSubject(subject, "UTF-8");
            message.setText(body, "UTF-8");
            Transport.send(message);
            return Either.right(true);
        } catch (MessagingException | RuntimeException error) {
            return Either.left(new FetchError.Transport("mail send", error));
        }
    }

    /** A fresh session per send: the properties are cheap and are never shared. */
    private static Session session(MailConfig.Smtp smtp) {
        Properties properties = new Properties();
        properties.put("mail.smtp.host", smtp.host());
        properties.put("mail.smtp.port", String.valueOf(smtp.port()));
        properties.put("mail.smtp.connectiontimeout", CONNECT_TIMEOUT_MS);
        properties.put("mail.smtp.timeout", READ_TIMEOUT_MS);
        properties.put("mail.smtp.writetimeout", WRITE_TIMEOUT_MS);
        properties.put("mail.smtp.starttls.enable",
                String.valueOf(smtp.tls() == MailConfig.Smtp.Tls.STARTTLS));
        properties.put("mail.smtp.ssl.enable",
                String.valueOf(smtp.tls() == MailConfig.Smtp.Tls.SSL));

        Authenticator authenticator = null;
        if (smtp.hasCredentials()) {
            properties.put("mail.smtp.auth", "true");
            authenticator = new Authenticator() {
                @Override
                protected PasswordAuthentication getPasswordAuthentication() {
                    return new PasswordAuthentication(smtp.user(), smtp.password());
                }
            };
        }
        return Session.getInstance(properties, authenticator);
    }
}
