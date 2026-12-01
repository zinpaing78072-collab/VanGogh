package vangogh.net;

import io.vavr.control.Try;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

/**
 * Deezer's public chart route: keyless, and unlike genius.com it is not behind
 * a Cloudflare challenge. It supplies the trending rows (title + artist); the
 * Genius id, artwork and detail page still come from {@code api.genius.com}.
 */
public class DeezerChartClient implements ChartSource {

    private static final String CHART_URL = "https://api.deezer.com/chart/0/tracks?limit=20";

    private static final String USER_AGENT = "VanGogh/0.1";

    private static final Duration TIMEOUT = Duration.ofSeconds(8);

    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(TIMEOUT)
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    @Override
    public Try<ApiResponse> chartTracks() {
        return send(chartUrl());
    }

    static String chartUrl() {
        return CHART_URL;
    }

    private Try<ApiResponse> send(String url) {
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(TIMEOUT)
                .header("User-Agent", USER_AGENT)
                .header("Accept", "application/json")
                .GET()
                .build();
        try {
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
            return Try.success(new ApiResponse(response.statusCode(), response.body(), null));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Try.failure(e);
        } catch (Exception e) {
            return Try.failure(e);
        }
    }
}
