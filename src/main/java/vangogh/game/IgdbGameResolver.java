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
import vangogh.llm.Normalize;
import vangogh.llm.Pick;
import vangogh.net.IgdbClient;
import vangogh.recommend.PickResolver;

/**
 * IGDB resolution for a whole recommendation batch. Each pick becomes one
 * labeled case-insensitive substring sub-query inside a single
 * {@code /multiquery} POST (at most ten per request), so six suggestions cost
 * one unit of the 4/s budget instead of six.
 *
 * <p><b>Multiquery rejects {@code search}.</b> A sub-query that uses
 * {@code search} is silently dropped and the whole reply comes back
 * {@code []} with HTTP 200 — verified against the live API. Picks therefore
 * use Apicalypse's case-insensitive infix matcher
 * ({@code where name ~ *"title"*}), sorted by {@code total_rating_count} so
 * the game readers mean sits inside the small window.
 *
 * <p>Matching stays as strict as the TheGamesDB resolver: normalized title
 * equality, the model's year when it supplied one, and editions excluded by
 * the query itself ({@code version_parent = null}). Among exact matches the
 * row with the most ratings wins, so a platform repack loses to the game the
 * reader means.
 */
public class IgdbGameResolver implements PickResolver<Game> {

    private static final int BATCH_SIZE = 10;
    private static final int PER_PICK_LIMIT = 10;

    private final IgdbClient client;

    public IgdbGameResolver(IgdbClient client) {
        this.client = client;
    }

    @Override
    public boolean batchesPicks() {
        return true;
    }

    /** Single-pick path, kept for callers that resolve one title at a time. */
    @Override
    public Either<FetchError, Option<Game>> resolve(Pick pick) {
        return client.searchGames(pick.title())
                .toEither()
                .mapLeft(error -> (FetchError) new FetchError.Transport("IGDB search", error))
                .flatMap(response -> response.isSuccess()
                        ? Either.<FetchError, String>right(response.body)
                        : Either.<FetchError, String>left(new FetchError.HttpStatus(
                                "IGDB search", response.statusCode, truncate(response.body, 300))))
                .flatMap(json -> parseArray(json))
                .flatMap(rows -> choose(pick, rows));
    }

    @Override
    public List<Either<FetchError, Option<Game>>> resolveAll(java.util.List<Pick> picks) {
        io.vavr.collection.List<Either<FetchError, Option<Game>>> outcomes = List.empty();
        for (List<Pick> batch : List.ofAll(picks).grouped(BATCH_SIZE)) {
            outcomes = outcomes.appendAll(resolveBatch(batch));
        }
        return outcomes;
    }

    private List<Either<FetchError, Option<Game>>> resolveBatch(List<Pick> batch) {
        String body = List.range(0, batch.size())
                .map(index -> subQuery("pick_" + index, batch.get(index)))
                .mkString("\n");

        Either<FetchError, String> payload = client.multiQuery(body)
                .toEither()
                .mapLeft(error -> (FetchError) new FetchError.Transport("IGDB recommendations", error))
                .flatMap(response -> response.isSuccess()
                        ? Either.<FetchError, String>right(response.body)
                        : Either.<FetchError, String>left(new FetchError.HttpStatus(
                                "IGDB recommendations", response.statusCode,
                                truncate(response.body, 300))));

        return payload.fold(
                error -> batch.map(ignored -> Either.<FetchError, Option<Game>>left(error)),
                json -> evaluate(batch, json));
    }

    /** The labeled multiquery reply, mapped back to the pick that asked for it. */
    private static List<Either<FetchError, Option<Game>>> evaluate(List<Pick> batch, String json) {
        Try<JsonArray> parsed = Try.of(() -> JsonParser.parseString(json).getAsJsonArray());
        if (parsed.isFailure()) {
            FetchError error = new FetchError.Payload(
                    "IGDB", "multiquery payload", parsed.getCause());
            return batch.map(ignored -> Either.<FetchError, Option<Game>>left(error));
        }

        java.util.Map<String, JsonArray> rowsByName = new java.util.HashMap<>();
        for (JsonElement element : parsed.get()) {
            if (!element.isJsonObject()) {
                continue;
            }
            JsonObject item = element.getAsJsonObject();
            JsonArray rows = item.has("result") && item.get("result").isJsonArray()
                    ? item.getAsJsonArray("result")
                    : new JsonArray();
            rowsByName.put(IgdbGameService.optString(item, "name"), rows);
        }

        return List.range(0, batch.size())
                .map(index -> choose(batch.get(index), rowsByName.get("pick_" + index)))
                .toList();
    }

    private static Either<FetchError, Option<Game>> choose(Pick pick, JsonArray rows) {
        if (rows == null || rows.isEmpty()) {
            return Either.right(Option.<Game>none());
        }

        String wanted = Normalize.key(pick.title());
        Integer year = pick.year();
        JsonObject best = null;
        int bestVotes = Integer.MIN_VALUE;

        for (JsonElement element : rows) {
            if (!element.isJsonObject()) {
                continue;
            }
            JsonObject row = element.getAsJsonObject();
            if (!Normalize.key(IgdbGameService.optString(row, "name")).equals(wanted)) {
                continue;
            }
            if (year != null
                    && year.intValue() != IgdbGameService.yearOf(IgdbGameService.optLong(row, "first_release_date"))) {
                continue;
            }
            int votes = IgdbGameService.optInt(row, "total_rating_count");
            if (best == null || votes > bestVotes) {
                best = row;
                bestVotes = votes;
            }
        }

        return Either.right(best == null
                ? Option.<Game>none()
                : Option.some(IgdbGameService.toGame(best)));
    }

    private static Either<FetchError, JsonArray> parseArray(String json) {
        return Try.of(() -> JsonParser.parseString(json).getAsJsonArray())
                .toEither()
                .mapLeft(error -> (FetchError) new FetchError.Payload(
                        "IGDB", "search results", error));
    }

    private static String subQuery(String label, Pick pick) {
        return "query games \"" + label + "\" {\n"
                + "  fields " + IgdbClient.CARD_FIELDS + ";\n"
                + "  where name ~ *\"" + IgdbClient.escape(pick.title()) + "\"*"
                + " & version_parent = null;\n"
                + "  sort total_rating_count desc;\n"
                + "  limit " + PER_PICK_LIMIT + ";\n"
                + "};";
    }

    private static String truncate(String value, int max) {
        if (value == null) {
            return "null";
        }
        return value.length() > max ? value.substring(0, max) + "…" : value;
    }
}
