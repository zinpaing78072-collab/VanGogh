package vangogh.net;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertTrue;

class DeezerChartClientTest {

    @Test
    void chartUrlAsksForTheTopTracksWithoutAKey() {
        String url = DeezerChartClient.chartUrl();

        assertTrue(url.startsWith("https://api.deezer.com/chart/0/tracks?"), url);
        assertTrue(url.contains("limit=20"), url);
        // Genius' own web chart is Cloudflare-challenged; the chart must not go there.
        assertTrue(!url.contains("genius.com"), url);
    }
}
