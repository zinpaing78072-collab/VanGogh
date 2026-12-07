package vangogh.game;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import io.vavr.collection.List;
import io.vavr.control.Either;
import io.vavr.control.Option;
import io.vavr.control.Try;

import vangogh.error.FetchError;
import vangogh.net.ApiResponse;
import vangogh.net.IgdbClient;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * IGDB's answer to the game form: one request for trending, one for a search,
 * one for a detail record, and a single multi-query for a whole recommendation
 * batch. Unlike TheGamesDB's separate records/images/dictionary calls, IGDB
 * expands nested relations inline, so the rate budget stays mostly idle.
 */
public class IgdbGameService implements GameService {

    private final IgdbClient client;

    // Poster data URIs by URL; re-renders must not re-download the same image.
    private final Map<String, String> posterCache = new ConcurrentHashMap<>();

    public IgdbGameService(IgdbClient client) {
        this.client = client;
    }

    public IgdbGameService(String clientId, String clientSecret) {
        this(new IgdbClient(clientId, clientSecret));
    }

    @Override
    public Either<FetchError, java.util.List<Game>> fetchTrending() {
        return client.trending()
                .toEither()
                .mapLeft(e -> (FetchError) new FetchError.Transport("IGDB trending", e))
                .flatMap(res -> requireSuccess("IGDB trending", res))
                .flatMap(this::parseRows);
    }

    @Override
    public Either<FetchError, java.util.List<Game>> searchGames(String query) {
        return (query == null || query.trim().isEmpty())
                ? fetchTrending()
                : client.searchGames(query.trim())
                        .toEither()
                        .mapLeft(e -> (FetchError) new FetchError.Transport("IGDB search", e))
                        .flatMap(res -> requireSuccess("IGDB search", res))
                        .flatMap(this::parseRows);
    }

    /**
     * The recommendation resolver shares this service's client, so the 4/s
     * gate and the token cache are genuinely process-wide.
     */
    @Override
    public IgdbGameResolver resolver() {
        return new IgdbGameResolver(client);
    }

    private Either<FetchError, String> requireSuccess(String api, ApiResponse res) {
        return res.isSuccess()
                ? Either.right(res.body)
                : Either.left(new FetchError.HttpStatus(api, res.statusCode, truncate(res.body, 300)));
    }

    private Either<FetchError, java.util.List<Game>> parseRows(String body) {
        Try<java.util.List<Game>> parsed = Try.of(() -> {
            JsonArray rows = JsonParser.parseString(body).getAsJsonArray();
            return List.range(0, rows.size())
                    .map(i -> toGame(rows.get(i).getAsJsonObject()))
                    .toJavaList();
        });
        return parsed.toEither()
                .mapLeft(e -> (FetchError) new FetchError.Payload("IGDB", "payload shape", e));
    }

    /** Lenient facade for tests and tooling; structure failures yield an empty list. */
    public java.util.List<Game> parseGames(String json) {
        return parseRows(json).getOrElse(java.util.List.of());
    }

    /** One card row, shared with {@link IgdbGameResolver}. */
    static Game toGame(JsonObject row) {
        int id = optInt(row, "id");
        String title = optString(row, "name");
        String release = dateOf(optLong(row, "first_release_date"));
        String genre = joinNames(row.getAsJsonArray("genres"));
        String overview = optString(row, "summary");
        String poster = IgdbClient.coverUrl(nested(row, "cover", "image_id"));
        return new Game(id, title.isEmpty() ? "Untitled" : title, release, "", genre, overview, poster);
    }

    // -------------------------------------------------------------- detail

    @Override
    public Either<FetchError, GameDetail> gameDetail(int gameId) {
        if (gameId <= 0) {
            return Either.left(new FetchError.BadInput("game id", "missing"));
        }
        return client.gameById(gameId)
                .toEither()
                .mapLeft(e -> (FetchError) new FetchError.Transport("IGDB game", e))
                .flatMap(res -> requireSuccess("IGDB game", res))
                .flatMap(this::composeDetail);
    }

    private Either<FetchError, GameDetail> composeDetail(String body) {
        return Try.of(() -> {
                    JsonArray rows = JsonParser.parseString(body).getAsJsonArray();
                    if (rows.isEmpty()) {
                        throw new IllegalStateException("empty games array");
                    }
                    return IgdbGameDetailMapper.compose(rows.get(0).getAsJsonObject());
                })
                .toEither()
                .mapLeft(e -> (FetchError) new FetchError.Payload("IGDB", "game detail", e));
    }

    // -------------------------------------------------------------- images

    @Override
    public Option<String> posterDataUri(String posterUrl) {
        return cached(posterUrl, client::loadPosterDataUri);
    }

    @Override
    public Option<String> detailImageDataUri(String imageUrl) {
        return cached(imageUrl, client::loadDetailImageDataUri);
    }

    private Option<String> cached(String url,
                                  java.util.function.Function<String, Option<String>> fetch) {
        return Option.of(url)
                .filter(value -> !value.isEmpty())
                .flatMap(value -> Option.of(posterCache.get(value))
                        .orElse(() -> fetch.apply(value).peek(uri -> cachePut(value, uri))));
    }

    private void cachePut(String url, String uri) {
        if (posterCache.size() >= 512) {
            posterCache.clear();
        }
        posterCache.put(url, uri);
    }

    // --------------------------------------------------------------- atoms

    static String dateOf(long epochSeconds) {
        return epochSeconds > 0
                ? Instant.ofEpochSecond(epochSeconds).atZone(ZoneOffset.UTC).toLocalDate().toString()
                : "";
    }

    static int yearOf(long epochSeconds) {
        return epochSeconds > 0
                ? Instant.ofEpochSecond(epochSeconds).atZone(ZoneOffset.UTC).getYear()
                : 0;
    }

    private static String joinNames(JsonArray array) {
        if (array == null || array.isEmpty()) {
            return "";
        }
        return List.range(0, array.size())
                .map(i -> array.get(i))
                .filter(JsonElement::isJsonObject)
                .map(JsonElement::getAsJsonObject)
                .map(row -> optString(row, "name"))
                .filter(name -> !name.isEmpty())
                .distinct()
                .mkString(" · ");
    }

    static String nested(JsonObject object, String parent, String child) {
        JsonElement element = object.get(parent);
        return element != null && element.isJsonObject()
                ? optString(element.getAsJsonObject(), child)
                : "";
    }

    static int optInt(JsonObject object, String key) {
        return Option.of(object.get(key))
                .filter(element -> !element.isJsonNull())
                .map(JsonElement::getAsInt)
                .getOrElse(0);
    }

    static long optLong(JsonObject object, String key) {
        return Option.of(object.get(key))
                .filter(element -> !element.isJsonNull())
                .map(JsonElement::getAsLong)
                .getOrElse(0L);
    }

    static String optString(JsonObject object, String key) {
        return Option.of(object.get(key))
                .filter(element -> !element.isJsonNull())
                .map(JsonElement::getAsString)
                .getOrElse("");
    }

    private static String truncate(String value, int max) {
        if (value == null) {
            return "null";
        }
        return value.length() > max ? value.substring(0, max) + "…" : value;
    }
}
