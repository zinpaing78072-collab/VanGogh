package vangogh.account;

import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import io.vavr.control.Either;
import vangogh.error.FetchError;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

/**
 * Sends one email through Resend's HTTP API. Failures are values, never
 * exceptions: a missing key is {@link FetchError.Auth} (the page renders setup
 * instructions), a non-2xx answer is {@link FetchError.HttpStatus} with a body
 * excerpt, and IO failures are {@link FetchError.Transport}.
 *
 * <p>{@code InterruptedException} is re-flagged at this boundary, like
 * {@code LlmClient}: vavr treats interrupts as fatal, so the flag is restored
 * before the failure travels on as a value.
 */
public class HttpEmailSender implements EmailSender {

    private static final URI ENDPOINT = URI.create("https://api.resend.com/emails");
    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(10);
    private static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(20);

    private static final int BODY_EXCERPT = 300;

    private final MailConfig config;
    private final URI endpoint;
    private final HttpClient http;

    public HttpEmailSender(MailConfig config) {
        this(config, ENDPOINT, HttpClient.newBuilder()
                .connectTimeout(CONNECT_TIMEOUT)
                .build());
    }

    /** Test seam: a local endpoint and a client that is not built per test. */
    HttpEmailSender(MailConfig config, URI endpoint, HttpClient http) {
        this.config = config;
        this.endpoint = endpoint;
        this.http = http;
    }

    @Override
    public Either<FetchError, Boolean> send(String to, String subject, String body) {
        MailConfig mail = config.normalized();
        if (!mail.isConfigured()) {
            return Either.left(new FetchError.Auth(
                    "mail.send", FetchError.Auth.Reason.EMAIL_NOT_CONFIGURED));
        }

        HttpRequest request = HttpRequest.newBuilder(endpoint)
                .timeout(REQUEST_TIMEOUT)
                .header("Authorization", "Bearer " + mail.apiKey())
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(
                        payload(mail, to, subject, body), StandardCharsets.UTF_8))
                .build();

        try {
            HttpResponse<String> response = http.send(
                    request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            int status = response.statusCode();
            if (status >= 200 && status < 300) {
                return Either.right(true);
            }
            return Either.left(new FetchError.HttpStatus(
                    "Resend", status, excerpt(response.body())));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Either.left(new FetchError.Transport("mail send", e));
        } catch (IOException | RuntimeException e) {
            return Either.left(new FetchError.Transport("mail send", e));
        }
    }

    /** The four fields Resend needs; Gson escapes the subject and body. */
    private static String payload(MailConfig config, String to, String subject, String body) {
        JsonObject root = new JsonObject();
        root.addProperty("from", config.from());
        JsonArray recipients = new JsonArray();
        recipients.add(to);
        root.add("to", recipients);
        root.addProperty("subject", subject);
        root.addProperty("text", body);
        return new Gson().toJson(root);
    }

    private static String excerpt(String body) {
        String text = body == null ? "" : body;
        return text.length() > BODY_EXCERPT ? text.substring(0, BODY_EXCERPT) + "…" : text;
    }
}
