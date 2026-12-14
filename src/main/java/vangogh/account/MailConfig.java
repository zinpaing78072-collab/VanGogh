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
 * The mail settings: the sender address plus either a Resend API key or an SMTP
 * server.
 *
 * <p>One source of truth: {@code ~/.van-gogh/mail.conf} ({@code key=value}
 * lines, {@code #}/{@code ;} comments). Environment variables are deliberately
 * not consulted, for the same reason as {@link vangogh.llm.LlmConfig}: the key
 * typed into the file must be the key the sender uses. A missing file is a
 * normal state, not an exception — callers get a config with no sender and the
 * flow answers "email is not configured".
 *
 * <p>Provider choice: an explicit {@code provider = resend | smtp} wins. With
 * no provider line, a {@code smtpHost} selects SMTP and anything else stays on
 * Resend, so an existing key-only file keeps working unchanged and a local sink
 * (Mailpit) needs only a host and port.
 *
 * <p>The record holds secrets and prints every component through the default
 * {@code toString}; never log a {@code MailConfig}.
 */
public record MailConfig(String apiKey, String from, Smtp smtp) {

    /** Resend's shared test sender; works without a verified domain. */
    public static final String DEFAULT_FROM = "onboarding@resend.dev";

    /** The submission port every provider offers; Mailpit's default is 1025. */
    public static final int DEFAULT_SMTP_PORT = 587;

    public static final Path CONFIG_PATH =
            Path.of(System.getProperty("user.home"), ".van-gogh", "mail.conf");

    /** A key-only config: Resend, no SMTP server. */
    public MailConfig(String apiKey, String from) {
        this(apiKey, from, null);
    }

    /** True when this config talks SMTP instead of Resend's HTTP API. */
    public boolean isSmtp() {
        return smtp != null;
    }

    /** A non-blank key, or an SMTP host, is the one requirement for sending. */
    public boolean isConfigured() {
        return isSmtp()
                ? smtp.host() != null && !smtp.host().isBlank()
                : apiKey != null && !apiKey.isBlank();
    }

    /** Trimmed values, with the defaults when the file leaves them blank. */
    public MailConfig normalized() {
        return new MailConfig(
                apiKey == null ? null : apiKey.trim(),
                from == null || from.isBlank() ? DEFAULT_FROM : from.trim(),
                smtp == null ? null : smtp.normalized());
    }

    /**
     * The file's values; a missing file is a right with no provider and the
     * default sender. An unreadable file is a {@link FetchError.Transport}
     * value.
     */
    public static Either<FetchError, MailConfig> read(Path file) {
        return Try.of(() -> readValues(file))
                .toEither()
                .mapLeft(cause -> (FetchError) new FetchError.Transport("mail.conf", cause))
                .map(values -> {
                    String provider = firstNonBlank(values.get("provider"));
                    String host = firstNonBlank(values.get("smtpHost"));
                    boolean wantsSmtp = provider == null
                            ? host != null
                            : provider.equalsIgnoreCase("smtp");
                    return new MailConfig(
                            firstNonBlank(values.get("apiKey")),
                            firstNonBlank(values.get("from"), DEFAULT_FROM),
                            wantsSmtp
                                    ? new Smtp(host,
                                    port(values.get("smtpPort")),
                                    firstNonBlank(values.get("smtpUser")),
                                    values.get("smtpPassword"),
                                    tls(values.get("smtpTls")))
                                    : null);
                });
    }

    /**
     * The SMTP half of the file. A blank host is a configured-but-unusable
     * sender, so the page still answers with the setup message instead of
     * silently falling back to Resend.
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
