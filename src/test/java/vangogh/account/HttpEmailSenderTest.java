package vangogh.account;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import io.vavr.control.Either;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import vangogh.error.FetchError;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The Resend request is asserted against a local server: no provider, no key,
 * no network. What matters is the contract the signup flow leans on — one POST
 * with the bearer key and four JSON fields, and every failure as a
 * {@link FetchError} value.
 */
class HttpEmailSenderTest {

    private HttpServer server;

    @AfterEach
    void stopServer() {
        if (server != null) {
            server.stop(0);
        }
    }

    private interface Handler {
        void handle(HttpExchange exchange) throws IOException;
    }

    private URI serve(Handler handler) throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/emails", exchange -> {
            try {
                handler.handle(exchange);
            } finally {
                exchange.close();
            }
        });
        server.start();
        return URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/emails");
    }

    private static void answer(HttpExchange exchange, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        exchange.getResponseBody().write(bytes);
    }

    private static MailConfig configured() {
        return new MailConfig("re_test_key", "hello@example.com");
    }

    private static HttpEmailSender sender(URI endpoint, MailConfig config) {
        return new HttpEmailSender(config, endpoint, HttpClient.newHttpClient());
    }

    @Test
    void aSuccessfulSendPostsTheBearerKeyAndTheFourFields() throws Exception {
        List<String> methods = new CopyOnWriteArrayList<>();
        List<String> paths = new CopyOnWriteArrayList<>();
        List<String> auth = new CopyOnWriteArrayList<>();
        List<String> contentTypes = new CopyOnWriteArrayList<>();
        List<String> bodies = new CopyOnWriteArrayList<>();
        URI endpoint = serve(exchange -> {
            methods.add(exchange.getRequestMethod());
            paths.add(exchange.getRequestURI().getPath());
            auth.add(exchange.getRequestHeaders().getFirst("Authorization"));
            contentTypes.add(exchange.getRequestHeaders().getFirst("Content-Type"));
            bodies.add(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            answer(exchange, 200, "{\"id\":\"msg_1\"}");
        });

        Either<FetchError, Boolean> result = sender(endpoint, configured())
                .send("student@example.com", "Your VanGogh code", "123456 is your code");

        assertTrue(result.isRight(), () -> String.valueOf(result.getLeft()));
        assertTrue(result.get());

        assertEquals("POST", methods.get(0));
        assertEquals("/emails", paths.get(0));
        assertEquals("Bearer re_test_key", auth.get(0));
        assertEquals("application/json", contentTypes.get(0));

        JsonObject body = JsonParser.parseString(bodies.get(0)).getAsJsonObject();
        assertEquals("hello@example.com", body.get("from").getAsString());
        JsonArray recipients = body.getAsJsonArray("to");
        assertEquals(1, recipients.size());
        assertEquals("student@example.com", recipients.get(0).getAsString());
        assertEquals("Your VanGogh code", body.get("subject").getAsString());
        assertEquals("123456 is your code", body.get("text").getAsString());
    }

    @Test
    void aNonTwoHundredStatusCarriesTheBodyExcerpt() throws Exception {
        URI endpoint = serve(exchange ->
                answer(exchange, 422, "{\"message\":\"invalid from address\"}"));

        Either<FetchError, Boolean> result = sender(endpoint, configured())
                .send("student@example.com", "subject", "body");

        FetchError.HttpStatus error = assertInstanceOf(FetchError.HttpStatus.class, result.getLeft());
        assertEquals("Resend", error.api());
        assertEquals(422, error.status());
        assertEquals("{\"message\":\"invalid from address\"}", error.bodyExcerpt());
        assertTrue(FetchError.uiMessage(error).contains("HTTP 422"), FetchError.uiMessage(error));
    }

    @Test
    void aLongErrorBodyIsExcerptedAtThreeHundredCharacters() throws Exception {
        String longBody = "x".repeat(400);
        URI endpoint = serve(exchange -> answer(exchange, 500, longBody));

        Either<FetchError, Boolean> result = sender(endpoint, configured())
                .send("student@example.com", "subject", "body");

        FetchError.HttpStatus error = assertInstanceOf(FetchError.HttpStatus.class, result.getLeft());
        assertEquals(301, error.bodyExcerpt().length());
        assertTrue(error.bodyExcerpt().endsWith("…"), error.bodyExcerpt());
    }

    @Test
    void aClosedPortIsATransportError() {
        // Port 1 is never bound: connecting is refused immediately, so the test
        // does not wait out the 10 s connect timeout.
        Either<FetchError, Boolean> result = sender(URI.create("http://127.0.0.1:1/emails"), configured())
                .send("student@example.com", "subject", "body");

        FetchError.Transport error = assertInstanceOf(FetchError.Transport.class, result.getLeft());
        assertEquals("mail send", error.op());
    }

    @Test
    void anUnconfiguredSenderSendsNothing() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        URI endpoint = serve(exchange -> {
            calls.incrementAndGet();
            answer(exchange, 200, "{}");
        });

        Either<FetchError, Boolean> result = sender(endpoint, new MailConfig("   ", MailConfig.DEFAULT_FROM))
                .send("student@example.com", "subject", "body");

        FetchError.Auth error = assertInstanceOf(FetchError.Auth.class, result.getLeft());
        assertEquals("mail.send", error.op());
        assertEquals(FetchError.Auth.Reason.EMAIL_NOT_CONFIGURED, error.reason());
        assertEquals(0, calls.get(), "an unconfigured sender must not call Resend");
    }
}
