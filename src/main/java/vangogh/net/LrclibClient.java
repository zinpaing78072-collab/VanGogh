package vangogh.net;

import io.vavr.control.Try;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

/**
 * LRCLIB (lrclib.net) client — the song-detail lyrics source.
 *
 * <p>One call: {@code /api/search?q=...} answers a JSON array of lyric records
 * (synced LRC, plain text or instrumental) whose best match is picked by
 * {@link vangogh.music.LyricsService}. No API key is needed; LRCLIB asks every
 * client to identify itself in the User-Agent so it can raise the rate limit,
 * which is why the header names the app (see the API docs' "Client
 * identification").
 */
public class LrclibClient {

    private static final String BASE = "https://lrclib.net";

    /** The identification LRCLIB requires; a bare library UA lands in the low tier. */
    private static final String USER_AGENT = "VanGogh/0.1 (Java desktop lyrics client)";

    /** Bounded so a lyrics lookup can never pin the shared IO pool for long. */
    private static final Duration TIMEOUT = Duration.ofSeconds(5);

    private final HttpClient http = HttpClient.newBuilder()
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    /** Search by free text ({@code q}); up to 20 records come back. */
    public Try<ApiResponse> search(String query) {
        String url = BASE + "/api/search?q=" + URLEncoder.encode(query, StandardCharsets.UTF_8);
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                    .timeout(TIMEOUT)
                    .header("User-Agent", USER_AGENT)
                    .header("Accept", "application/json")
                    .GET()
                    .build();
            HttpResponse<String> response =
                    http.send(request, HttpResponse.BodyHandlers.ofString());
            return Try.success(new ApiResponse(response.statusCode(), response.body(), null));
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return Try.failure(error);
        } catch (Exception error) {
            return Try.failure(error);
        }
    }

    static String userAgent() {
        return USER_AGENT;
    }
}
