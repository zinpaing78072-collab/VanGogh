package vangogh.net;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.util.Base64;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Cover transport: Open Library's cover host answers 302 to archive.org, so the
 * client has to follow redirects. Java's default policy (NEVER) returns the 302
 * with an empty body, which made every direct cover fetch look like a failure
 * and left old covers to the wsrv.nl proxy — which 404s some of them, blanking
 * the card ("A Beautiful Mind", cover 480024, was the repro).
 *
 * <p>The tests run against a loopback server: the real redirect target is the
 * internet, and this pins the policy, not the host.
 */
class OpenLibraryClientTest {

    private static final byte[] JPEG = { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0x00, 0x10, 0x4A, 0x46 };

    private HttpServer server;

    @AfterEach
    void stopServer() {
        if (server != null) {
            server.stop(0);
        }
    }

    private String startServer() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/cover.jpg", exchange -> {
            exchange.getResponseHeaders().add("Content-Type", "image/jpeg");
            exchange.sendResponseHeaders(200, JPEG.length);
            exchange.getResponseBody().write(JPEG);
            exchange.close();
        });
        server.createContext("/redirect", exchange -> {
            exchange.getResponseHeaders().add("Location", "/cover.jpg");
            exchange.sendResponseHeaders(302, -1);
            exchange.close();
        });
        server.createContext("/missing", exchange -> {
            exchange.sendResponseHeaders(404, -1);
            exchange.close();
        });
        server.start();
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    @Test
    void followsTheCoverRedirectInsteadOfTreatingItAsAFailure() throws Exception {
        String base = startServer();

        String uri = new OpenLibraryClient().fetchAsUri(base + "/redirect");

        assertTrue(uri.startsWith("data:image/jpeg;base64,"), "a 302 must resolve to the image");
        assertArrayEquals(JPEG, Base64.getDecoder().decode(uri.substring(uri.indexOf(',') + 1)));
    }

    @Test
    void stillRejectsANonImageStatus() throws Exception {
        String base = startServer();

        assertThrows(IllegalStateException.class,
                () -> new OpenLibraryClient().fetchAsUri(base + "/missing"));
    }
}
