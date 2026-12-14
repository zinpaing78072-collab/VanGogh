package vangogh.account;

import io.vavr.control.Either;
import io.vavr.control.Try;
import vangogh.error.FetchError;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * The SMTP settings: the server, optional credentials and the sender address.
 *
 * <p>One source of truth: {@code ~/.van-gogh/mail.conf} ({@code key=value}
 * lines, {@code #}/{@code ;} comments). Environment variables are deliberately
 * not consulted, for the same reason as {@link vangogh.llm.LlmConfig}: the
 * values typed into the file must be the values the sender uses. A missing file
 * is a normal state, not an exception — callers get a config that reports
 * itself unconfigured and the gate answers "email is not configured".
 *
 * <p>SMTP is the only transport. A local sink (Mailpit), a consumer mailbox
 * with an app password and a relay all speak it, so one sender covers every
 * case without an API key to hold.
 *
 * <p>The record holds a password and prints every component through the
 * default {@code toString}; never log a {@code MailConfig}.
 */
public record MailConfig(String from, Smtp smtp) {

    /** The submission port every provider offers; Mailpit's default is 1025. */
    public static final int DEFAULT_SMTP_PORT = 587;

    public static final Path CONFIG_PATH =
            Path.of(System.getProperty("user.home"), ".van-gogh", "mail.conf");

    /** A config with no server: the sender answers {@code EMAIL_NOT_CONFIGURED}. */
    public static MailConfig none() {
        return new MailConfig(null, null);
    }

    /** A server host and a sender address are the two things sending needs. */
    public boolean isConfigured() {
        MailConfig clean = normalized();
        return clean.from() != null && clean.host() != null;
    }

    /** The server host, or null when the file names none. */
    public String host() {
        if (smtp == null || smtp.host() == null || smtp.host().isBlank()) {
            return null;
        }
        return smtp.host().trim();
    }

    /**
     * Trimmed values with the defaults filled in. A blank {@code from} falls
     * back to the SMTP user, which is what Gmail and most providers rewrite the
     * sender to anyway.
     */
    public MailConfig normalized() {
        Smtp clean = smtp == null ? null : smtp.normalized();
        return new MailConfig(
                firstNonBlank(from, clean == null ? null : clean.user()),
                clean);
    }

    /**
     * The file's values; a missing file is a right with no server. An
     * unreadable file is a {@link FetchError.Transport} value.
     */
    public static Either<FetchError, MailConfig> read(Path file) {
        return Try.of(() -> readValues(file))
                .toEither()
                .mapLeft(cause -> (FetchError) new FetchError.Transport("mail.conf", cause))
                .map(values -> new MailConfig(
                        firstNonBlank(values.get("from")),
                        new Smtp(
                                firstNonBlank(values.get("smtpHost")),
                                port(values.get("smtpPort")),
                                firstNonBlank(values.get("smtpUser")),
                                values.get("smtpPassword"),
                                tls(values.get("smtpTls")))));
    }

    /**
     * The SMTP half of the file. A blank host is a configured-but-unusable
     * sender, so the gate answers with the setup message instead of pretending
     * a mail went out.
     */
    public record Smtp(String host, int port, String user, String password, Tls tls) {

        /** How the connection is protected; {@code NONE} is for a local sink. */
        public enum Tls { STARTTLS, SSL, NONE }

        /** Authentication is opt-in: a local sink and many relays take none. */
        public boolean hasCredentials() {
            return user != null && !user.isBlank();
        }

        /**
         * Trimmed values with the defaults filled in. Spaces are removed from
         * the password: Gmail prints an app password as four groups of four
         * ("abcd efgh ijkl mnop") but accepts it only without them, and
         * pasting the displayed form is the common failure.
         */
        public Smtp normalized() {
            return new Smtp(
                    host == null ? null : host.trim(),
                    port > 0 && port <= 65_535 ? port : DEFAULT_SMTP_PORT,
                    user == null ? null : user.trim(),
                    password == null ? null : password.replace(" ", "").trim(),
                    tls == null ? Tls.STARTTLS : tls);
        }
    }

    private static Map<String, String> readValues(Path file) throws Exception {
        if (!Files.isRegularFile(file)) {
            return Map.of();
        }
        Map<String, String> values = new HashMap<>();
        for (String line : Files.readAllLines(file, StandardCharsets.UTF_8)) {
            String stripped = line.strip();
            // Windows editors (Notepad) like to prepend a UTF-8 BOM. Left in
            // place it becomes part of the first key name and the config
            // silently reads as empty.
            if (!stripped.isEmpty() && stripped.charAt(0) == '\uFEFF') {
                stripped = stripped.substring(1).strip();
            }
            if (stripped.isEmpty() || stripped.startsWith("#") || stripped.startsWith(";")) {
                continue;
            }
            int equals = stripped.indexOf('=');
            if (equals <= 0) {
                continue;
            }
            String key = stripped.substring(0, equals).strip();
            String value = stripped.substring(equals + 1).strip();
            if (!key.isEmpty() && !value.isEmpty()) {
                values.put(key, value);
            }
        }
        return values;
    }

    private static int port(String value) {
        if (value == null) {
            return DEFAULT_SMTP_PORT;
        }
        try {
            int port = Integer.parseInt(value.trim());
            return port > 0 && port <= 65_535 ? port : DEFAULT_SMTP_PORT;
        } catch (NumberFormatException error) {
            return DEFAULT_SMTP_PORT;
        }
    }

    private static Smtp.Tls tls(String value) {
        if (value == null) {
            return Smtp.Tls.STARTTLS;
        }
        return switch (value.trim().toLowerCase(Locale.ROOT)) {
            case "none", "off", "false" -> Smtp.Tls.NONE;
            case "ssl", "smtps", "implicit" -> Smtp.Tls.SSL;
            default -> Smtp.Tls.STARTTLS;
        };
    }

    private static String firstNonBlank(String... candidates) {
        for (String candidate : candidates) {
            if (candidate != null && !candidate.isBlank()) {
                return candidate.trim();
            }
        }
        return null;
    }
}
