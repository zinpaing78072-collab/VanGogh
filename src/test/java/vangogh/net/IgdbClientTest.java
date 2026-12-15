package vangogh.net;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.net.URLEncoder;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class IgdbClientTest {

    @Test
    void coverUrlsUseTheNamedRendition() {
        assertEquals("", IgdbClient.coverUrl(null));
        assertEquals("", IgdbClient.coverUrl(""));
        assertEquals(
                "https://images.igdb.com/igdb/image/upload/t_cover_big/co1abc.jpg",
                IgdbClient.coverUrl("co1abc"));
        assertEquals(
                "https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co1abc.jpg",
                IgdbClient.largeCoverUrl("co1abc"));
        assertEquals(
                "https://images.igdb.com/igdb/image/upload/t_1080p/sc1.jpg",
                IgdbClient.screenshotUrl("sc1"));
        assertEquals(
                "https://images.igdb.com/igdb/image/upload/t_720p/sc1.jpg",
                IgdbClient.stillUrl("sc1"));
    }

    @Test
    void imageSourcesOfferDirectAndProxyInTheChosenOrder() {
        String direct = "https://images.igdb.com/igdb/image/upload/t_cover_big/co1abc.jpg";
        String proxied = "https://wsrv.nl/?url=" + URLEncoder.encode(direct, StandardCharsets.UTF_8);

        assertEquals(List.of(direct, proxied), IgdbClient.imageSources(direct, false));
        assertEquals(List.of(proxied, direct), IgdbClient.imageSources(direct, true));
    }

    @Test
    void imageSourcesIgnoreForeignHosts() {
        assertTrue(IgdbClient.imageSources("https://example.test/poster.jpg", false).isEmpty());
        assertTrue(IgdbClient.imageSources(null, false).isEmpty());
    }

    @Test
    void escapeKeepsApicalypseStringsSingleLineAndQuotedOnce() {
        assertEquals("Halo 'Combat Evolved'",
                IgdbClient.escape("  Halo; \"Combat Evolved\"\n"));
        assertEquals("", IgdbClient.escape(null));
    }

    @Test
    void aTransportFailureIsRetriedOnceAndSucceeds() throws Exception {
        AtomicInteger attempts = new AtomicInteger();
        AtomicInteger pauses = new AtomicInteger();
        java.net.ConnectException refusal = new java.net.ConnectException("Connection refused");

        String result = IgdbClient.retryTransportFailure(() -> {
            if (attempts.incrementAndGet() == 1) {
                throw refusal;
            }
            return "games";
        }, pause -> pauses.addAndGet((int) pause));

        assertEquals("games", result);
        assertEquals(2, attempts.get(), "a refused connection costs exactly one retry");
        assertTrue(pauses.get() > 0, "the retry waits before trying again");
    }

    @Test
    void aSecondTransportFailureSurfacesAndKeepsTheFirstAsSuppressed() {
        AtomicInteger attempts = new AtomicInteger();
        AtomicInteger pauses = new AtomicInteger();
        java.net.ConnectException first = new java.net.ConnectException("Connection refused");
        java.net.http.HttpConnectTimeoutException second =
                new java.net.http.HttpConnectTimeoutException("HTTP connect timed out");

        Exception thrown = assertThrows(Exception.class, () -> IgdbClient.retryTransportFailure(() -> {
            throw attempts.incrementAndGet() == 1 ? first : second;
        }, pause -> pauses.incrementAndGet()));

        assertSame(second, thrown);
        assertArrayEquals(new Throwable[] {first}, thrown.getSuppressed());
        assertEquals(2, attempts.get(), "the retry is bounded, not a loop");
        assertEquals(1, pauses.get());
    }

    @Test
    void aNonTransportFailureIsNotRetried() {
        AtomicInteger attempts = new AtomicInteger();
        AtomicInteger pauses = new AtomicInteger();

        Exception thrown = assertThrows(IllegalStateException.class,
                () -> IgdbClient.retryTransportFailure(() -> {
                    attempts.incrementAndGet();
                    throw new IllegalStateException("IGDB request interrupted");
                }, pause -> pauses.incrementAndGet()));

        assertEquals("IGDB request interrupted", thrown.getMessage());
        assertEquals(1, attempts.get(), "an interrupted thread or malformed body is not a transport fault");
        assertEquals(0, pauses.get());
    }

    @Test
    void aClientNeedsBothTwitchCredentials() {
        assertFalse(new IgdbClient("", "").configured());
        assertFalse(new IgdbClient("id-only", "").configured());
        assertFalse(new IgdbClient("", "secret-only").configured());
        assertTrue(new IgdbClient("id", "secret").configured());
    }

    @Test
    void aQueryIsAPostWithTheTwitchCredentialsAndTheBody() throws Exception {
        IgdbClient client = new IgdbClient("id", "secret");

        assertEquals("https://api.igdb.com/v4/games", client.apiUrl("games"));
        assertEquals("https://api.igdb.com/v4/multiquery", client.apiUrl("multiquery"));

        var request = client.buildRequest("games", "fields id;", "token-1");
        assertEquals("https://api.igdb.com/v4/games", request.url().toString());
        assertEquals("POST", request.method(), "IGDB reads are POSTs, body and all");
        assertEquals("id", request.header("Client-ID"));
        assertEquals("Bearer token-1", request.header("Authorization"));
        assertNull(request.header("X-Relay-Key"), "nothing sits in front of IGDB here");
    }
}
