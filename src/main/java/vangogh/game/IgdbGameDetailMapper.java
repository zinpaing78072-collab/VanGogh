package vangogh.game;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

import vangogh.net.IgdbClient;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;

/**
 * Folds one expanded IGDB game record into a {@link GameDetail}. IGDB sends
 * relations inline ({@code platforms.name}, {@code involved_companies.company.name},
 * {@code screenshots.image_id}, {@code similar_games.*}), so the whole page
 * comes from a single request.
 *
 * <p>Nothing is invented. A record without screenshots leaves {@code heroUrl}
 * empty, a record without companies leaves the publisher/developer rail rows
 * out, and {@code rating} stays empty because IGDB's {@code total_rating} is
 * a score, not the age rating this field has always carried. The score appears
 * in the record sheet as a fact instead.
 */
final class IgdbGameDetailMapper {

    private static final int MAX_STILLS = 6;
    private static final int MAX_RELATED = 6;

    private IgdbGameDetailMapper() {
    }

    static GameDetail compose(JsonObject game) {
        int id = optInt(game, "id");
        String title = optString(game, "name");
        long epoch = optLong(game, "first_release_date");
        String releaseDate = dateOf(epoch);
        int year = yearOf(epoch);
        String overview = firstNonEmpty(optString(game, "summary"), optString(game, "storyline"));
        String youtube = youtubeUrl(game.getAsJsonArray("videos"));
        String record = firstNonEmpty(optString(game, "url"),
                "https://www.igdb.com/games/" + id);

        List<String> genres = names(game.getAsJsonArray("genres"));
        List<String> platforms = names(game.getAsJsonArray("platforms"));
        Companies companies = companies(game.getAsJsonArray("involved_companies"));

        String boxart = IgdbClient.largeCoverUrl(nested(game, "cover", "image_id"));
        List<String> stills = new ArrayList<>();
        String hero = hero(game.getAsJsonArray("screenshots"),
                game.getAsJsonArray("artworks"), stills);

        return new GameDetail(
                id,
                title.isEmpty() ? "Untitled" : title,
                releaseDate,
                year,
                "",
                0,
                List.copyOf(genres),
                List.copyOf(platforms),
                List.copyOf(companies.publishers()),
                List.copyOf(companies.developers()),
                overview,
                youtube,
                record,
                boxart,
                hero,
                List.copyOf(stills),
                List.copyOf(facts(releaseDate, ratingText(game), platforms, genres, companies, id)),
                "similar",
                List.copyOf(related(game.getAsJsonArray("similar_games"))));
    }

    /** {@code total_rating} is 0–100; shown as "87/100" on the record sheet. */
    private static String ratingText(JsonObject game) {
        double rating = optDouble(game, "total_rating");
        return rating > 0 ? Math.round(rating) + "/100" : "";
    }

    private static List<GameDetail.Fact> facts(
            String releaseDate, String rating,
            List<String> platforms, List<String> genres,
            Companies companies, int id) {
        List<GameDetail.Fact> facts = new ArrayList<>();
        addFact(facts, "Release", releaseDate);
        addFact(facts, "Rating", rating);
        addFact(facts, "Platform", String.join(" · ", platforms));
        addFact(facts, "Genres", String.join(" · ", genres));
        addFact(facts, "Publisher", String.join(" · ", companies.publishers()));
        addFact(facts, "Developer", String.join(" · ", companies.developers()));
        addFact(facts, "Game ID", id > 0 ? String.valueOf(id) : "");
        return facts;
    }

    private static void addFact(List<GameDetail.Fact> facts, String label, String value) {
        if (value != null && !value.isEmpty()) {
            facts.add(new GameDetail.Fact(label, value));
        }
    }

    // ------------------------------------------------------------------ art

    /** First screenshot as hero, up to six as stills; artwork only when no screenshot exists. */
    private static String hero(JsonArray screenshots, JsonArray artworks, List<String> stills) {
        String hero = "";
        if (screenshots != null) {
            for (JsonElement element : screenshots) {
                if (!element.isJsonObject()) {
                    continue;
                }
                String imageId = optString(element.getAsJsonObject(), "image_id");
                if (imageId.isEmpty()) {
                    continue;
                }
                if (hero.isEmpty()) {
                    hero = IgdbClient.screenshotUrl(imageId);
                }
                if (stills.size() < MAX_STILLS) {
                    stills.add(IgdbClient.stillUrl(imageId));
                }
            }
        }
        if (hero.isEmpty() && artworks != null) {
            for (JsonElement element : artworks) {
                if (!element.isJsonObject()) {
                    continue;
                }
                String imageId = optString(element.getAsJsonObject(), "image_id");
                if (!imageId.isEmpty()) {
                    hero = IgdbClient.screenshotUrl(imageId);
                    break;
                }
            }
        }
        return hero;
    }

    // ------------------------------------------------------------- related

    private static List<GameDetail.Related> related(JsonArray rows) {
        List<GameDetail.Related> out = new ArrayList<>();
        if (rows == null) {
            return out;
        }
        for (JsonElement element : rows) {
            if (!element.isJsonObject()) {
                continue;
            }
            JsonObject row = element.getAsJsonObject();
            int id = optInt(row, "id");
            String title = optString(row, "name");
            if (id <= 0 || title.isEmpty()) {
                continue;
            }
            double rating = optDouble(row, "total_rating");
            out.add(new GameDetail.Related(
                    id,
                    title,
                    yearOf(optLong(row, "first_release_date")),
                    rating > 0 ? String.valueOf(Math.round(rating)) : "",
                    String.join(" · ", names(row.getAsJsonArray("genres"))),
                    IgdbClient.coverUrl(nested(row, "cover", "image_id"))));
            if (out.size() >= MAX_RELATED) {
                break;
            }
        }
        return out;
    }

    // --------------------------------------------------------------- atoms

    private static Companies companies(JsonArray rows) {
        List<String> developers = new ArrayList<>();
        List<String> publishers = new ArrayList<>();
        if (rows != null) {
            for (JsonElement element : rows) {
                if (!element.isJsonObject()) {
                    continue;
                }
                JsonObject row = element.getAsJsonObject();
                String name = nested(row, "company", "name");
                if (name.isEmpty()) {
                    continue;
                }
                if (bool(row, "developer") && !developers.contains(name)) {
                    developers.add(name);
                }
                if (bool(row, "publisher") && !publishers.contains(name)) {
                    publishers.add(name);
                }
            }
        }
        return new Companies(List.copyOf(developers), List.copyOf(publishers));
    }

    private static List<String> names(JsonArray rows) {
        List<String> out = new ArrayList<>();
        if (rows == null) {
            return out;
        }
        for (JsonElement element : rows) {
            if (!element.isJsonObject()) {
                continue;
            }
            String name = optString(element.getAsJsonObject(), "name");
            if (!name.isEmpty() && !out.contains(name)) {
                out.add(name);
            }
        }
        return out;
    }

    private static String youtubeUrl(JsonArray videos) {
        if (videos != null) {
            for (JsonElement element : videos) {
                if (!element.isJsonObject()) {
                    continue;
                }
                String videoId = optString(element.getAsJsonObject(), "video_id");
                if (!videoId.isEmpty()) {
                    return "https://www.youtube.com/watch?v=" + videoId;
                }
            }
        }
        return "";
    }

    private static String dateOf(long epochSeconds) {
        return epochSeconds > 0
                ? Instant.ofEpochSecond(epochSeconds).atZone(ZoneOffset.UTC).toLocalDate().toString()
                : "";
    }

    private static int yearOf(long epochSeconds) {
        return epochSeconds > 0
                ? Instant.ofEpochSecond(epochSeconds).atZone(ZoneOffset.UTC).getYear()
                : 0;
    }

    private static String firstNonEmpty(String first, String second) {
        return first != null && !first.isEmpty() ? first : (second == null ? "" : second);
    }

    private static String nested(JsonObject object, String parent, String child) {
        JsonElement element = object.get(parent);
        return element != null && element.isJsonObject()
                ? optString(element.getAsJsonObject(), child)
                : "";
    }

    private static int optInt(JsonObject object, String key) {
        JsonElement element = object.get(key);
        return element == null || element.isJsonNull() ? 0 : element.getAsInt();
    }

    private static long optLong(JsonObject object, String key) {
        JsonElement element = object.get(key);
        return element == null || element.isJsonNull() ? 0L : element.getAsLong();
    }

    private static double optDouble(JsonObject object, String key) {
        JsonElement element = object.get(key);
        return element == null || element.isJsonNull() ? 0d : element.getAsDouble();
    }

    private static boolean bool(JsonObject object, String key) {
        JsonElement element = object.get(key);
        return element != null && !element.isJsonNull() && element.getAsBoolean();
    }

    private static String optString(JsonObject object, String key) {
        JsonElement element = object.get(key);
        return element == null || element.isJsonNull() ? "" : element.getAsString();
    }

    private record Companies(List<String> developers, List<String> publishers) {
    }
}
