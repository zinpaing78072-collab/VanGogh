package vangogh.net;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import io.vavr.Tuple2;
import io.vavr.control.Option;
import io.vavr.control.Try;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Deque;
import java.util.List;
import java.util.concurrent.Semaphore;

/**
 * IGDB v4 transport: Twitch client-credentials auth, the shared rate budget,
 * and the two query shapes the game form needs.
 *
 * <p>The API allows <b>4 requests per second</b> and <b>8 open requests</b> at
 * once. Both limits are process-wide, so the gate lives here, in the one
 * client the app constructs, rather than at call sites. A 429 backs off (the
 * {@code Retry-After} header when present); a 401 refreshes the token once; a
 * transport failure — a connect timeout, a refused connection, or a DNS answer
 * that points at a retired edge — retries once after a short pause.
 *
 * <p>IGDB queries are Apicalypse bodies sent with POST, not URL parameters.
 * Image URLs live on {@code images.igdb.com} and do not count against the API
 * budget; they stream through the same {@code wsrv.nl} failover and preference
 * marker as the other forms' artwork.
 *
 * <p>Requests ride on OkHttp rather than the JDK client because a name here can
 * resolve to four addresses of which half never finish a handshake. OkHttp
 * walks the list; the JDK client dialed the first one and gave up.
 */
public class IgdbClient {

    static final String BASE = "https://api.igdb.com/v4";
    private static final String TOKEN_URL = "https://id.twitch.tv/oauth2/token";
    static final String IMAGE_BASE = "https://images.igdb.com/igdb/image/upload/";
    private static final String IMAGE_PROXY = "https://wsrv.nl/?url=";

    private static final int REQUESTS_PER_SECOND = 4;
    private static final int MAX_OPEN_REQUESTS = 8;
    private static final long ONE_SECOND_NANOS = 1_000_000_000L;
    private static final int MAX_RETRIES = 2;
    private static final long TRANSPORT_RETRY_PAUSE_MILLIS = 400L;
    private static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(10);
    private static final Duration IMAGE_TIMEOUT = Duration.ofSeconds(5);
    /** Per-address budget: a dead edge is abandoned after this, not after 10 s. */
    private static final Duration TRANSPORT_CONNECT_TIMEOUT = Duration.ofSeconds(2);
    private static final MediaType REQUEST_TYPE = MediaType.get("text/plain; charset=utf-8");
    private static final Path PROXY_MARKER = Path.of(
            System.getProperty("user.home"), ".van-gogh", "poster-proxy.conf");

    /** Fields every card needs, shared by search, trending and the resolver. */
    public static final String CARD_FIELDS = "name,first_release_date,summary,genres.name,"
            + "cover.image_id,total_rating,total_rating_count";

    /** One record with everything the detail page reads, nested expansions included. */
    static final String DETAIL_FIELDS = "name,summary,storyline,first_release_date,"
            + "total_rating,total_rating_count,url,"
            + "cover.image_id,artworks.image_id,screenshots.image_id,"
            + "genres.name,platforms.name,"
            + "involved_companies.company.name,involved_companies.developer,involved_companies.publisher,"
            + "videos.video_id,"
            + "similar_games.name,similar_games.first_release_date,similar_games.total_rating,"
            + "similar_games.genres.name,similar_games.cover.image_id";

    private final String clientId;
    private final String clientSecret;
    /**
     * Queries. The connect timeout is short on purpose: {@code api.igdb.com}
     * answers with four addresses and two of them never complete a handshake
     * from some networks, so a dead edge has to be cheap to abandon. OkHttp
     * tries the next address on its own; the JDK client tried one and gave up.
     */
    private final OkHttpClient http = new OkHttpClient.Builder()
            .connectTimeout(TRANSPORT_CONNECT_TIMEOUT)
            .readTimeout(REQUEST_TIMEOUT)
            .callTimeout(REQUEST_TIMEOUT.plus(TRANSPORT_CONNECT_TIMEOUT))
            .build();

    /** Artwork: same address fallback, a tighter budget, no rate-limit gate. */
    private final OkHttpClient imageHttp = http.newBuilder()
            .readTimeout(IMAGE_TIMEOUT)
            .callTimeout(IMAGE_TIMEOUT.plus(TRANSPORT_CONNECT_TIMEOUT))
            .build();

    /** The 8-open-request ceiling, shared by every caller. */
    private final Semaphore openRequests = new Semaphore(MAX_OPEN_REQUESTS);

    /** Start times of the last second's requests, guarded by {@link #rateLock}. */
    private final Object rateLock = new Object();
    private final Deque<Long> requestStarts = new ArrayDeque<>();

    private final Object tokenLock = new Object();
    private volatile String accessToken;
    private volatile long tokenExpiresAt;

    private volatile boolean preferProxy = posterProxyPreferred();

    public IgdbClient(String clientId, String clientSecret) {
        this.clientId = clientId == null ? "" : clientId.trim();
        this.clientSecret = clientSecret == null ? "" : clientSecret.trim();
    }

    /**
     * False when the Twitch pair is missing; callers surface a clear error
     * instead of a network round-trip.
     */
    public boolean configured() {
        return !clientId.isEmpty() && !clientSecret.isEmpty();
    }

    // ------------------------------------------------------------ queries

    /**
     * IGDB's fuzzy title search, newest editions excluded. Relevance order is
     * kept: the resolver filters exact titles out of the returned rows.
     */
    public Try<ApiResponse> searchGames(String query) {
        return post("games", "search \"" + escape(query) + "\"; fields " + CARD_FIELDS
                + "; where version_parent = null; limit 20;");
    }

    /**
     * IGDB has no hand-curated trending list; the most-rated games are the
     * closest honest equivalent. One request, unlike TheGamesDB's id batches.
     */
    public Try<ApiResponse> trending() {
        return post("games", "fields " + CARD_FIELDS
                + "; where total_rating_count != null & version_parent = null & cover != null"
                + "; sort total_rating_count desc; limit 20;");
    }

    public Try<ApiResponse> gameById(int id) {
        return post("games", "fields " + DETAIL_FIELDS + "; where id = " + id + ";");
    }

    /**
     * Up to ten labeled sub-queries in one HTTP request — one unit against the
     * 4/s budget. The game resolver uses this to look up a whole
     * recommendation batch at once.
     */
    public Try<ApiResponse> multiQuery(String body) {
        return post("multiquery", body);
    }

    /**
     * One POST with token refresh on 401, a bounded backoff on 429, and one
     * retry when the connection itself fails. Transport failures that survive
     * that retry stay {@code Try.failure}; callers map them to
     * {@code FetchError.Transport}.
     */
    public Try<ApiResponse> post(String endpoint, String body) {
        if (!configured()) {
            return Try.failure(new IllegalStateException(
                    "IGDB is not configured: set IGDB_CLIENT_ID and "
                            + "IGDB_CLIENT_SECRET"));
        }
        return Try.of(() -> {
            Reply reply = retryTransportFailure(
                    () -> sendOnce(endpoint, body), IgdbClient::sleepMillis);
            if (reply.status() == 401) {
                invalidateToken();
                reply = retryTransportFailure(
                        () -> sendOnce(endpoint, body), IgdbClient::sleepMillis);
            }
            for (int attempt = 1; attempt <= MAX_RETRIES && reply.status() == 429; attempt++) {
                sleepBeforeRetry(reply.retryAfter(), attempt);
                reply = retryTransportFailure(
                        () -> sendOnce(endpoint, body), IgdbClient::sleepMillis);
            }
            return new ApiResponse(reply.status(), reply.body(), null);
        });
    }

    /**
     * Runs {@code attempt} once, and again after {@code pause} when the first
     * try failed at the transport level. A stale DNS answer, a refused
     * connection, or a connect timeout is the failure a plain retry fixes, and
     * IGDB reads are idempotent so a duplicate request costs nothing. Anything
     * that is not an {@link IOException} — an interrupted thread, a malformed
     * body — is not a transport problem and propagates untouched.
     */
    static <T> T retryTransportFailure(java.util.concurrent.Callable<T> attempt,
                                       java.util.function.LongConsumer pause) throws Exception {
        try {
            return attempt.call();
        } catch (IOException first) {
            pause.accept(TRANSPORT_RETRY_PAUSE_MILLIS);
            try {
                return attempt.call();
            } catch (IOException second) {
                second.addSuppressed(first);
                throw second;
            }
        }
    }

    private Reply sendOnce(String endpoint, String body) throws Exception {
        awaitPermit();
        openRequests.acquire();
        try {
            try (Response response = http.newCall(buildRequest(endpoint, body, accessToken())).execute()) {
                String payload = response.body() == null ? "" : response.body().string();
                return new Reply(response.code(), payload, response.header("retry-after"));
            }
        } finally {
            openRequests.release();
        }
    }

    /** One request, with the Twitch credentials IGDB expects. */
    Request buildRequest(String endpoint, String body, String token) {
        return new Request.Builder()
                .url(apiUrl(endpoint))
                .header("Accept", "application/json")
                .header("Client-ID", clientId)
                .header("Authorization", "Bearer " + token)
                .post(RequestBody.create(body, REQUEST_TYPE))
                .build();
    }

    /** The full URL for one IGDB endpoint. */
    String apiUrl(String endpoint) {
        return BASE + "/" + endpoint;
    }

    /** Blocks until a slot in the rolling one-second window is free. */
    private void awaitPermit() {
        while (true) {
            long now = System.nanoTime();
            long waitNanos;
            synchronized (rateLock) {
                while (!requestStarts.isEmpty()
                        && now - requestStarts.peekFirst() >= ONE_SECOND_NANOS) {
                    requestStarts.pollFirst();
                }
                if (requestStarts.size() < REQUESTS_PER_SECOND) {
                    requestStarts.addLast(now);
                    return;
                }
                waitNanos = ONE_SECOND_NANOS - (now - requestStarts.peekFirst());
            }
            sleepMillis(Math.max(1, waitNanos / 1_000_000));
        }
    }

    private static void sleepBeforeRetry(String retryAfter, int attempt) {
        long millis = 1_000L * attempt;
        if (retryAfter != null) {
            try {
                millis = Math.max(millis, Long.parseLong(retryAfter.trim()) * 1_000L);
            } catch (NumberFormatException ignored) {
                // Retry-After can be an HTTP date; the attempt-based delay stands.
            }
        }
        sleepMillis(Math.min(millis, 5_000L));
    }

    /**
     * vavr treats {@link InterruptedException} as fatal, so the limiter's sleep
     * is caught at this boundary: the flag is restored and a non-fatal marker
     * carries the stop through the {@code Try} chain.
     */
    private static void sleepMillis(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("IGDB request interrupted", e);
        }
    }

    // --------------------------------------------------------------- auth

    private String accessToken() throws Exception {
        String current = accessToken;
        if (current != null && Instant.now().getEpochSecond() < tokenExpiresAt - 60) {
            return current;
        }
        synchronized (tokenLock) {
            current = accessToken;
            if (current != null && Instant.now().getEpochSecond() < tokenExpiresAt - 60) {
                return current;
            }
            String url = TOKEN_URL
                    + "?client_id=" + URLEncoder.encode(clientId, StandardCharsets.UTF_8)
                    + "&client_secret=" + URLEncoder.encode(clientSecret, StandardCharsets.UTF_8)
                    + "&grant_type=client_credentials";
            Request request = new Request.Builder()
                    .url(url)
                    .post(RequestBody.create(new byte[0], null))
                    .build();
            int status;
            String payload;
            try (Response response = http.newCall(request).execute()) {
                status = response.code();
                payload = response.body() == null ? "" : response.body().string();
            }
            if (status != 200) {
                throw new IllegalStateException("IGDB token HTTP " + status
                        + ": " + truncate(payload, 200));
            }
            JsonObject json = JsonParser.parseString(payload).getAsJsonObject();
            accessToken = json.get("access_token").getAsString();
            tokenExpiresAt = Instant.now().getEpochSecond() + json.get("expires_in").getAsLong();
            return accessToken;
        }
    }

    private void invalidateToken() {
        accessToken = null;
        tokenExpiresAt = 0;
    }

    // -------------------------------------------------------------- images

    public static String coverUrl(String imageId) {
        return imageUrl(imageId, "t_cover_big");
    }

    public static String largeCoverUrl(String imageId) {
        return imageUrl(imageId, "t_cover_big_2x");
    }

    public static String screenshotUrl(String imageId) {
        return imageUrl(imageId, "t_1080p");
    }

    public static String stillUrl(String imageId) {
        return imageUrl(imageId, "t_720p");
    }

    private static String imageUrl(String imageId, String size) {
        return imageId == null || imageId.isEmpty()
                ? ""
                : IMAGE_BASE + size + "/" + imageId + ".jpg";
    }

    static List<String> imageSources(String imageUrl, boolean proxyFirst) {
        List<String> sources = new ArrayList<>();
        if (imageUrl == null || !imageUrl.startsWith(IMAGE_BASE)) {
            return sources;
        }
        String proxyUrl = IMAGE_PROXY + URLEncoder.encode(imageUrl, StandardCharsets.UTF_8);
        if (proxyFirst) {
            sources.add(proxyUrl);
            sources.add(imageUrl);
        } else {
            sources.add(imageUrl);
            sources.add(proxyUrl);
        }
        return sources;
    }

    public Option<String> loadPosterDataUri(String posterUrl) {
        return PosterFailover.firstSuccess(imageSources(posterUrl, preferProxy), this::fetchAsUri)
                .peek(pair -> rememberPosterSource(pair._1().startsWith(IMAGE_PROXY)))
                .map(Tuple2::_2);
    }

    public Option<String> loadDetailImageDataUri(String imageUrl) {
        return loadPosterDataUri(imageUrl);
    }

    private String fetchAsUri(String source) throws Exception {
        Request request = new Request.Builder().url(source).get().build();
        int status;
        String contentType;
        byte[] body;
        try (Response response = imageHttp.newCall(request).execute()) {
            status = response.code();
            contentType = response.header("content-type");
            body = response.body() == null ? new byte[0] : response.body().bytes();
        }
        if (status != 200) {
            throw new IllegalStateException("image source returned HTTP " + status);
        }
        String uri = toDataUri(body, contentType);
        if (uri == null) {
            throw new IllegalStateException("image body was empty");
        }
        return uri;
    }

    private void rememberPosterSource(boolean proxied) {
        if (preferProxy != proxied) {
            preferProxy = proxied;
            savePosterProxyPreference(proxied);
        }
    }

    private static boolean posterProxyPreferred() {
        return Try.of(() -> Files.isRegularFile(PROXY_MARKER)).getOrElse(false);
    }

    private static void savePosterProxyPreference(boolean proxied) {
        Try.run(() -> {
            Files.createDirectories(PROXY_MARKER.getParent());
            if (proxied) {
                Files.writeString(PROXY_MARKER, "proxy");
            } else {
                Files.deleteIfExists(PROXY_MARKER);
            }
        });
    }

    static String toDataUri(byte[] bytes, String contentType) {
        if (bytes == null || bytes.length == 0) {
            return null;
        }
        String mime = contentType != null
                ? contentType.split(";")[0].trim()
                : "image/jpeg";
        if (!mime.startsWith("image/")) {
            mime = "image/jpeg";
        }
        return "data:" + mime + ";base64,"
                + Base64.getEncoder().encodeToString(bytes);
    }

    // -------------------------------------------------------------- atoms

    public static String escape(String value) {
        if (value == null) {
            return "";
        }
        return value.replace("\\", " ")
                .replace("\"", "'")
                .replace(";", " ")
                .replaceAll("\\s+", " ")
                .trim();
    }

    private static String truncate(String value, int max) {
        if (value == null) {
            return "null";
        }
        return value.length() > max ? value.substring(0, max) + "…" : value;
    }

    private record Reply(int status, String body, String retryAfter) {
    }
}
