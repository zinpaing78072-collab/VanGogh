package vangogh.account;

/**
 * Picks the sender the config asks for. The rest of the app only sees
 * {@link EmailSender}, so this is the single place that knows there are two
 * implementations.
 */
public final class EmailSenders {

    private EmailSenders() {
    }

    /** SMTP when the file names a server (or forces it), Resend otherwise. */
    public static EmailSender of(MailConfig config) {
        return config != null && config.isSmtp()
                ? new SmtpEmailSender(config)
                : new HttpEmailSender(config);
    }
}
