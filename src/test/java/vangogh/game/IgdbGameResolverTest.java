package vangogh.game;

import io.vavr.control.Either;
import io.vavr.control.Option;
import io.vavr.control.Try;
import org.junit.jupiter.api.Test;
import vangogh.error.FetchError;
import vangogh.llm.Pick;
import vangogh.net.ApiResponse;
import vangogh.net.IgdbClient;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class IgdbGameResolverTest {

    /** IgdbClient with canned multiquery replies and recorded bodies; no network. */
    static class StubIgdbClient extends IgdbClient {
        final List<String> multiBodies = new ArrayList<>();
        final Deque<Try<ApiResponse>> replies = new ArrayDeque<>();
        Try<ApiResponse> searchReply = Try.success(new ApiResponse(200, "[]", null));

        StubIgdbClient() {
            super("id", "secret");
        }

        void reply(String body) {
            replies.add(Try.success(new ApiResponse(200, body, null)));
        }

        void fail(RuntimeException error) {
            replies.add(Try.failure(error));
        }

        @Override
        public Try<ApiResponse> multiQuery(String body) {
            multiBodies.add(body);
            return replies.isEmpty()
                    ? Try.success(new ApiResponse(200, "[]", null))
                    : replies.poll();
        }

        @Override
        public Try<ApiResponse> searchGames(String query) {
            return searchReply;
        }
    }

    private static Pick pick(String title) {
        return new Pick(title, null);
    }

    @Test
    void answersTenPicksPerMultiquery() {
        StubIgdbClient client = new StubIgdbClient();
        client.reply("[]");
        client.reply("[]");
        List<Pick> picks = IntStream.range(0, 12)
                .mapToObj(i -> pick("Game " + i))
                .toList();

        var outcomes =
                new IgdbGameResolver(client).resolveAll(picks);

        assertEquals(12, outcomes.size());
        assertEquals(2, client.multiBodies.size());

        // Labels restart at pick_0 inside each request; the tenth query is the
        // last one in the first body and the eleventh pick opens the second.
        assertTrue(client.multiBodies.get(0).contains("\"pick_9\""));
        assertTrue(client.multiBodies.get(0).contains("name ~ *\"Game 9\"*"));
        assertFalse(client.multiBodies.get(0).contains("Game 10"));
        assertTrue(client.multiBodies.get(1).contains("\"pick_1\""));
        assertTrue(client.multiBodies.get(1).contains("name ~ *\"Game 10\"*"));
        assertTrue(outcomes.forAll(outcome -> outcome.isRight()
                && outcome.get().isEmpty()));
    }

    @Test
    void multiqueryNeverUsesSearchBecauseIgdbDropsThoseSubqueries() {
        StubIgdbClient client = new StubIgdbClient();
        client.reply("[]");

        new IgdbGameResolver(client).resolveAll(List.of(pick("Halo"), pick("Hades")));

        assertEquals(1, client.multiBodies.size());
        assertFalse(client.multiBodies.get(0).contains("search "),
                "multiquery silently returns [] when a sub-query uses search");
        assertTrue(client.multiBodies.get(0).contains("name ~ *\"Halo\"*"));
        assertTrue(client.multiBodies.get(0).contains("sort total_rating_count desc"));
        assertTrue(client.multiBodies.get(0).contains("version_parent = null"));
    }

    @Test
    void prefersTheExactTitleOverALongerOne() {
        StubIgdbClient client = new StubIgdbClient();
        client.reply("""
                [{"name":"pick_0","result":[
                  {"id":9,"name":"Halo 3","first_release_date":1199145600,"total_rating_count":900},
                  {"id":1,"name":"Halo","first_release_date":1009843200,"total_rating_count":10}
                ]}]
                """);

        var outcomes =
                new IgdbGameResolver(client).resolveAll(List.of(pick("Halo")));

        assertEquals(1, outcomes.size());
        assertEquals(1, outcomes.get(0).get().get().id());
    }

    @Test
    void respectsTheModelsYearAndBreaksTiesByVotes() {
        StubIgdbClient client = new StubIgdbClient();
        client.reply("""
                [{"name":"pick_0","result":[
                  {"id":1,"name":"Halo","first_release_date":1009843200,"total_rating_count":5},
                  {"id":2,"name":"Halo","first_release_date":1009843200,"total_rating_count":50},
                  {"id":3,"name":"Halo","first_release_date":1420070400,"total_rating_count":900}
                ]}]
                """);

        var outcomes =
                new IgdbGameResolver(client).resolveAll(List.of(new Pick("Halo", "2002")));

        assertEquals(2, outcomes.get(0).get().get().id());
    }

    @Test
    void aCleanMissIsRightNone() {
        StubIgdbClient client = new StubIgdbClient();
        client.reply("[]");

        Either<FetchError, Option<Game>> outcome =
                new IgdbGameResolver(client).resolveAll(List.of(pick("Missing"))).get(0);

        assertTrue(outcome.isRight());
        assertTrue(outcome.get().isEmpty());
    }

    @Test
    void aFailedMultiqueryIsLeftForEveryPickInTheBatch() {
        StubIgdbClient client = new StubIgdbClient();
        client.fail(new RuntimeException("offline"));

        var outcomes =
                new IgdbGameResolver(client).resolveAll(List.of(pick("Alpha"), pick("Beta")));

        assertEquals(2, outcomes.size());
        assertTrue(outcomes.forAll(Either::isLeft));
        assertEquals("IGDB recommendations failed: offline",
                FetchError.uiMessage(outcomes.get(0).getLeft()));
    }

    @Test
    void aMalformedMultiqueryPayloadIsLeftForEveryPick() {
        StubIgdbClient client = new StubIgdbClient();
        client.reply("not json");

        var outcomes =
                new IgdbGameResolver(client).resolveAll(List.of(pick("Alpha"), pick("Beta")));

        assertTrue(outcomes.forAll(Either::isLeft));
        assertTrue(outcomes.get(0).getLeft() instanceof FetchError.Payload);
    }

    @Test
    void theSinglePickPathStillUsesSearch() {
        StubIgdbClient client = new StubIgdbClient();
        client.searchReply = Try.success(new ApiResponse(200,
                "[{\"id\":3,\"name\":\"Halo\",\"total_rating_count\":1}]", null));

        Either<FetchError, Option<Game>> outcome =
                new IgdbGameResolver(client).resolve(pick("Halo"));

        assertTrue(outcome.isRight());
        assertEquals(3, outcome.get().get().id());
    }
}
