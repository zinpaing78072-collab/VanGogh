package vangogh.account;

import io.vavr.control.Either;
import io.vavr.control.Try;
import vangogh.error.FetchError;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;

/**
 * The Resend settings: an API key and the address mail is sent from.
 *
 * <p>One source of truth: {@code ~/.van-gogh/mail.conf} ({@code key=value}
 * lines, {@code #}/{@code ;} comments). Environment variables are deliberately
 * not consulted, for the same reason as {@link vangogh.llm.LlmConfig}: the key
 * typed into the file must be the key the sender uses. A missing file is a
 * normal state, not an exception — callers get a config with no key and the
 * flow answers "email is not configured".
 *
 * <p>The record holds a secret and prints every component through the default
 * {@code toString}; never log a {@code MailConfig}.
 */
public record MailConfig(String apiKey, String from) {

    /** Resend's shared test sender; works without a verified domain. */
    public static final String DEFAULT_FROM = "onboarding@resend.dev";

    public static final Path CONFIG_PATH =
            Path.of(System.getProperty("user.home"), ".van-gogh", "mail.conf");

    /** A non-blank key is the one requirement for sending. */
    public boolean isConfigured() {
        return apiKey != null && !apiKey.isBlank();
    }

    /** Trimmed values, with the default sender when the file leaves it blank. */
    public MailConfig normalized() {
        return new MailConfig(
                apiKey == null ? null : apiKey.trim(),
                from == null || from.isBlank() ? DEFAULT_FROM : from.trim());
    }

    /**
     * The file's values; a missing file is a right with no key and the default
     * sender. An unreadable file is a {@link FetchError.Transport} value.
     */
    public static Either<FetchError, MailConfig> read(Path file) {
        return Try.of(() -> readValues(file))
                .toEither()
                .mapLeft(cause -> (FetchError) new FetchError.Transport("mail.conf", cause))
                .map(values -> new MailConfig(
                        firstNonBlank(values.get("apiKey")),
                        firstNonBlank(values.get("from"), DEFAULT_FROM)));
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

    private static String firstNonBlank(String... candidates) {
        for (String candidate : candidates) {
            if (candidate != null && !candidate.isBlank()) {
                return candidate.trim();
            }
        }
        return null;
    }
}
