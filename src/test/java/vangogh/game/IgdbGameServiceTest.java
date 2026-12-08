package vangogh.game;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class IgdbGameServiceTest {

    @Test
    void parsesCardsFromTheGamesArray() {
        String json = """
                [
                  {
                    "id": 42,
                    "name": "Sample Game",
                    "first_release_date": 1533081600,
                    "summary": "An adventure.",
                    "total_rating": 90.0,
                    "total_rating_count": 1200,
                    "genres": [{"id": 12, "name": "Role-playing (RPG)"}, {"id": 31, "name": "Adventure"}],
                    "cover": {"id": 9, "image_id": "cover42"}
                  }
                ]
                """;

        List<Game> games = new IgdbGameService("id", "secret").parseGames(json);

        assertEquals(1, games.size());
        Game game = games.get(0);
        assertEquals(42, game.id());
        assertEquals("Sample Game", game.game_title());
        assertEquals("2018-08-01", game.release_date());
        assertEquals("", game.ageRating());
        assertEquals("Role-playing (RPG) · Adventure", game.genre());
        assertEquals("An adventure.", game.overview());
        assertEquals("https://images.igdb.com/igdb/image/upload/t_cover_big/cover42.jpg",
                game.posterUrl());
    }

    @Test
    void aRecordWithoutCoverOrDateStillParses() {
        String json = """
                [{"id": 7, "name": "No Cover"}]
                """;

        Game game = new IgdbGameService("id", "secret").parseGames(json).get(0);

        assertEquals("", game.posterUrl());
        assertEquals("", game.release_date());
        assertEquals("", game.genre());
        assertEquals("Untitled", new IgdbGameService("id", "secret")
                .parseGames("[{\"id\": 8}]").get(0).game_title());
    }

    @Test
    void detailRecordCarriesArtRelationsAndScore() {
        JsonObject record = JsonParser.parseString("""
                {
                  "id": 1029,
                  "name": "Sample Game",
                  "summary": "An adventure.",
                  "first_release_date": 1533081600,
                  "total_rating": 87.6,
                  "url": "https://www.igdb.com/games/sample-game",
                  "cover": {"id": 1, "image_id": "co1abc"},
                  "screenshots": [{"image_id": "sc1"}, {"image_id": "sc2"}],
                  "genres": [{"id": 12, "name": "Role-playing (RPG)"}],
                  "platforms": [{"id": 6, "name": "PC (Microsoft Windows)"}],
                  "involved_companies": [
                    {"developer": true, "publisher": false, "company": {"name": "Dev Co"}},
                    {"developer": false, "publisher": true, "company": {"name": "Pub Co"}}
                  ],
                  "videos": [{"video_id": "abc123"}],
                  "similar_games": [
                    {
                      "id": 2,
                      "name": "Another Game",
                      "first_release_date": 1609459200,
                      "total_rating": 80.2,
                      "genres": [{"name": "Adventure"}],
                      "cover": {"image_id": "co2"}
                    }
                  ]
                }
                """).getAsJsonObject();

        GameDetail detail = IgdbGameDetailMapper.compose(record);

        assertEquals(1029, detail.id());
        assertEquals("Sample Game", detail.title());
        assertEquals("2018-08-01", detail.releaseDate());
        assertEquals(2018, detail.year());
        assertEquals("", detail.rating());
        assertEquals("An adventure.", detail.overview());
        assertEquals("https://www.youtube.com/watch?v=abc123", detail.youtubeUrl());
        assertEquals("https://www.igdb.com/games/sample-game", detail.recordUrl());
        assertEquals("https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co1abc.jpg",
                detail.boxartUrl());
        assertEquals("https://images.igdb.com/igdb/image/upload/t_1080p/sc1.jpg",
                detail.heroUrl());
        assertEquals(List.of(
                "https://images.igdb.com/igdb/image/upload/t_720p/sc1.jpg",
                "https://images.igdb.com/igdb/image/upload/t_720p/sc2.jpg"), detail.stillUrls());
        assertEquals(List.of("Dev Co"), detail.developers());
        assertEquals(List.of("Pub Co"), detail.publishers());
        assertEquals(List.of("Role-playing (RPG)"), detail.genres());
        assertEquals(List.of("PC (Microsoft Windows)"), detail.platforms());

        assertEquals("Release", detail.facts().get(0).label());
        assertEquals("88/100", fact(detail, "Rating"));
        assertEquals("PC (Microsoft Windows)", fact(detail, "Platform"));
        assertEquals("Pub Co", fact(detail, "Publisher"));
        assertEquals("Dev Co", fact(detail, "Developer"));
        assertEquals("1029", fact(detail, "Game ID"));

        assertEquals("similar", detail.relatedSource());
        assertEquals(1, detail.related().size());
        GameDetail.Related related = detail.related().get(0);
        assertEquals(2, related.id());
        assertEquals("Another Game", related.title());
        assertEquals(2021, related.year());
        assertEquals("80", related.rating());
        assertEquals("Adventure", related.genre());
        assertEquals("https://images.igdb.com/igdb/image/upload/t_cover_big/co2.jpg",
                related.posterUrl());
    }

    @Test
    void detailWithoutScreenshotsFallsBackToArtworkAndKeepsEmptySlots() {
        JsonObject record = JsonParser.parseString("""
                {
                  "id": 5,
                  "name": "Bare Record",
                  "artworks": [{"image_id": "art1"}]
                }
                """).getAsJsonObject();

        GameDetail detail = IgdbGameDetailMapper.compose(record);

        assertEquals("https://images.igdb.com/igdb/image/upload/t_1080p/art1.jpg",
                detail.heroUrl());
        assertTrue(detail.stillUrls().isEmpty());
        assertTrue(detail.related().isEmpty());
        assertEquals("https://www.igdb.com/games/5", detail.recordUrl());
    }

    private static String fact(GameDetail detail, String label) {
        return detail.facts().stream()
                .filter(fact -> fact.label().equals(label))
                .map(GameDetail.Fact::value)
                .findFirst()
                .orElse("");
    }
}
