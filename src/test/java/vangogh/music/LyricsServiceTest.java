package vangogh.music;

import io.vavr.control.Either;
import io.vavr.control.Try;
import org.junit.jupiter.api.Test;
import vangogh.error.FetchError;
import vangogh.net.ApiResponse;
import vangogh.net.LrclibClient;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Unit tests for {@link LyricsService}: the LRCLIB search seam, the record
 * picker, the LRC/plain parsers and the honest "not found" answers.
 */
class LyricsServiceTest {

    private static final String ANTI_HERO = """
        [{"trackName":"Anti-Hero","artistName":"Taylor Swift",
          "syncedLyrics":"[00:12.00] First line\\n[00:20.45] Second line\\n[00:31.10] Third line",
          "plainLyrics":"First line\\nSecond line\\nThird line","instrumental":false}]
        """;

    /** Answers each call from a scripted list, recording the queries it saw. */
    static class ScriptedClient extends LrclibClient {
        final List<String> bodies;
        final List<String> queries = new ArrayList<>();
        int status = 200;
        RuntimeException failure;

        ScriptedClient(String... bodies) {
            this.bodies = new ArrayList<>(Arrays.asList(bodies));
        }

        @Override
        public Try<ApiResponse> search(String query) {
            queries.add(query);
            if (failure != null) {
                return Try.failure(failure);
            }
            String body = bodies.isEmpty() ? "[]" : bodies.remove(0);
            return Try.success(new ApiResponse(status, body, null));
        }
    }

    @Test
    void findsTheExactTrackAndKeepsTheLrcTimings() {
        ScriptedClient client = new ScriptedClient(ANTI_HERO);

        SongLyrics result = new LyricsService(client)
                .search("Anti-Hero", "Taylor Swift").get();

        assertEquals(SongLyrics.FOUND, result.status());
        assertTrue(result.timed());
        assertEquals(3, result.lines().size());
        assertEquals("0:12", result.lines().get(0).time());
        assertEquals("First line", result.lines().get(0).text());
        assertEquals("0:31", result.lines().get(2).time());
        assertEquals("Anti-Hero Taylor Swift", client.queries.get(0));
    }

    @Test
    void aPlainRecordIsFoundButNotTimed() {
        ScriptedClient client = new ScriptedClient(
                """
                [{"trackName":"Anti-Hero","artistName":"Taylor Swift",
                  "syncedLyrics":null,"plainLyrics":"First line\\nSecond line",
                  "instrumental":false}]
                """);

        SongLyrics result = new LyricsService(client)
                .search("Anti-Hero", "Taylor Swift").get();

        assertEquals(SongLyrics.FOUND, result.status());
        assertFalse(result.timed());
        assertEquals(2, result.lines().size());
        assertEquals("", result.lines().get(0).time());
        assertEquals("First line", result.lines().get(0).text());
    }

    @Test
    void anEmptySearchIsNotFound() {
        SongLyrics result = new LyricsService(new ScriptedClient("[]"))
                .search("Anti-Hero", "Taylor Swift").get();

        assertEquals(SongLyrics.NOT_FOUND, result.status());
        assertTrue(result.lines().isEmpty());
    }

    @Test
    void aRecordThatOnlySharesAWordWithTheTitleIsRejected() {
        ScriptedClient client = new ScriptedClient(
                """
                [{"trackName":"Hero","artistName":"Someone Else",
                  "syncedLyrics":"[00:01.00] Wrong song","plainLyrics":null,"instrumental":false}]
                """);

        SongLyrics result = new LyricsService(client)
                .search("Anti-Hero", "Taylor Swift").get();

        assertEquals(SongLyrics.NOT_FOUND, result.status(),
                "a weak title overlap must never paint another song's lyrics");
        assertTrue(result.lines().isEmpty());
    }

    @Test
    void instrumentalRecordsReportInstrumental() {
        ScriptedClient client = new ScriptedClient(
                """
                [{"trackName":"Anti-Hero","artistName":"Taylor Swift",
                  "plainLyrics":null,"syncedLyrics":null,"instrumental":true}]
                """);

        assertEquals(SongLyrics.INSTRUMENTAL,
                new LyricsService(client).search("Anti-Hero", "Taylor Swift").get().status());
    }

    @Test
    void theBestOfSeveralHitsWins() {
        ScriptedClient client = new ScriptedClient(
                """
                [{"trackName":"Anti-Hero (Live)","artistName":"Taylor Swift",
                  "syncedLyrics":"[00:01.00] live","plainLyrics":null,"instrumental":false},
                 {"trackName":"Anti-Hero","artistName":"Taylor Swift",
                  "syncedLyrics":"[00:02.00] studio","plainLyrics":null,"instrumental":false}]
                """);

        SongLyrics result = new LyricsService(client)
                .search("Anti-Hero", "Taylor Swift").get();

        assertTrue(result.timed());
        assertEquals("studio", result.lines().get(0).text());
    }

    @Test
    void aMissOnTheArtistRetriesWithTheTitleOnly() {
        ScriptedClient client = new ScriptedClient("[]", ANTI_HERO);

        SongLyrics result = new LyricsService(client)
                .search("Anti-Hero", "Taylor Swift feat. Someone").get();

        assertEquals(SongLyrics.FOUND, result.status());
        assertEquals(2, client.queries.size());
        assertEquals("Anti-Hero", client.queries.get(1));
    }

    @Test
    void aTransportFailureIsAnErrorNotAnEmptyResult() {
        ScriptedClient client = new ScriptedClient();
        client.failure = new RuntimeException("connection refused");

        Either<FetchError, SongLyrics> result = new LyricsService(client)
                .search("Anti-Hero", "Taylor Swift");

        assertTrue(result.isLeft());
        FetchError error = result.getLeft();
        assertInstanceOf(FetchError.Transport.class, error);
        assertTrue(FetchError.uiMessage(error).contains("LRCLIB search"));
    }

    @Test
    void aNonSuccessStatusIsAnHttpStatusError() {
        ScriptedClient client = new ScriptedClient();
        client.status = 429;

        assertInstanceOf(FetchError.HttpStatus.class,
                new LyricsService(client).search("Anti-Hero", "Taylor Swift").getLeft());
    }

    @Test
    void lrcParsingSkipsMetadataAndNonTimestampedLines() {
        List<LyricsLine> lines = LyricsService.parseLrc(
                "[ar:Taylor Swift]\n[00:05.50] Hello\nnot a timestamp\n[01:02] Minute");

        assertEquals(2, lines.size());
        assertEquals("0:05", lines.get(0).time());
        assertEquals("Hello", lines.get(0).text());
        assertEquals("1:02", lines.get(1).time());
        assertEquals("Minute", lines.get(1).text());
    }
}
