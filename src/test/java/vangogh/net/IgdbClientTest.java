package vangogh.net;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.net.URLEncoder;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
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
}
