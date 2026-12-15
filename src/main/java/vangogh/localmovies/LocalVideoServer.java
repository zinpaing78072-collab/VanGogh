package vangogh.localmovies;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.function.Predicate;

/**
 * Loopback HTTP server for the local videos.
 *
 * <p>The page cannot open a {@code file://} path, and a video element needs HTTP
 * range requests to seek and to start playing without fetching the whole film,
 * so the app serves the files itself. Two guards keep this from becoming a
 * general file server: the URL carries a random per-launch token, and only paths
 * already in {@code local_movie} (or listed by its picker) are served.
 *
 * <p>This is the My Music media-server pattern with the video MIME table and a
 * {@code /video} route. Range support is the part the player depends on:
 * without {@code Accept-Ranges}/{@code 206} every seek would restart the
 * download, and a two-hour film would never show a frame.
 */
public final class LocalVideoServer implements AutoCloseable {

    private static final int BUFFER = 64 * 1024;

    private static final Map<String, String> MIME = Map.ofEntries(
            Map.entry("mp4", "video/mp4"),
            Map.entry("m4v", "video/mp4"),
            Map.entry("mov", "video/quicktime"),
            Map.entry("webm", "video/webm"),
            Map.entry("ogv", "video/ogg"),
            Map.entry("mkv", "video/x-matroska"),
            Map.entry("avi", "video/x-msvideo"),
            Map.entry("wmv", "video/x-ms-wmv"),
            Map.entry("mpg", "video/mpeg"),
            Map.entry("mpeg", "video/mpeg"),
            Map.entry("m2ts", "video/mp2t"),
            Map.entry("ts", "video/mp2t"));

    private final HttpServer server;
    private final String token = UUID.randomUUID().toString().replace("-", "");
    private final String baseUrl;

    private LocalVideoServer(HttpServer server, Predicate<Path> allowed) {
        this.server = server;
        this.baseUrl = "http://127.0.0.1:" + server.getAddress().getPort()
                + "/video?token=" + token;
        server.createContext("/video", exchange -> serve(exchange, allowed));
        server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
        server.start();
    }

    public static LocalVideoServer start(Predicate<Path> allowed) throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        return new LocalVideoServer(server, allowed);
    }

    /** Prefix the page appends {@code &path=<uri>} to. */
    public String baseUrl() {
        return baseUrl;
    }

    @Override
    public void close() {
        server.stop(0);
    }

    private void serve(HttpExchange exchange, Predicate<Path> allowed) throws IOException {
        try {
            cors(exchange);
            if ("OPTIONS".equalsIgnoreCase(exchange.getRequestMethod())) {
                exchange.sendResponseHeaders(204, -1);
                return;
            }
            if (!("GET".equalsIgnoreCase(exchange.getRequestMethod())
                    || "HEAD".equalsIgnoreCase(exchange.getRequestMethod()))) {
                exchange.sendResponseHeaders(405, -1);
                return;
            }

            String query = exchange.getRequestURI().getRawQuery();
            String requested = queryValue(query, "path");
            if (!token.equals(queryValue(query, "token")) || requested == null || requested.isBlank()) {
                exchange.sendResponseHeaders(403, -1);
                return;
            }

            Path file;
            try {
                file = Path.of(URLDecoder.decode(requested, StandardCharsets.UTF_8))
                        .toAbsolutePath()
                        .normalize();
            } catch (RuntimeException badPath) {
                exchange.sendResponseHeaders(400, -1);
                return;
            }
            if (!Files.isRegularFile(file) || !allowed.test(file)) {
                exchange.sendResponseHeaders(404, -1);
                return;
            }

            String mime = MIME.getOrDefault(extension(file), "application/octet-stream");
            exchange.getResponseHeaders().set("Content-Type", mime);
            exchange.getResponseHeaders().set("Accept-Ranges", "bytes");
            exchange.getResponseHeaders().set("Cache-Control", "no-store");

            long total = Files.size(file);
            long start = 0;
            long end = total - 1;
            boolean partial = false;
            String range = exchange.getRequestHeaders().getFirst("Range");
            if (range != null && range.startsWith("bytes=") && total > 0) {
                long[] bounds = parseRange(range, total);
                if (bounds == null) {
                    exchange.getResponseHeaders().set("Content-Range", "bytes */" + total);
                    exchange.sendResponseHeaders(416, -1);
                    return;
                }
                start = bounds[0];
                end = bounds[1];
                partial = true;
                exchange.getResponseHeaders()
                        .set("Content-Range", "bytes " + start + "-" + end + "/" + total);
            }

            long length = total == 0 ? 0 : end - start + 1;
            exchange.getResponseHeaders().set("Content-Length", Long.toString(length));
            boolean head = "HEAD".equalsIgnoreCase(exchange.getRequestMethod());
            exchange.sendResponseHeaders(partial ? 206 : 200, head ? -1 : length);
            if (head) return;

            try (InputStream input = Files.newInputStream(file)) {
                input.skipNBytes(start);
                OutputStream output = exchange.getResponseBody();
                byte[] buffer = new byte[BUFFER];
                long remaining = length;
                while (remaining > 0) {
                    int read = input.read(buffer, 0, (int) Math.min(buffer.length, remaining));
                    if (read < 0) break;
                    output.write(buffer, 0, read);
                    remaining -= read;
                }
            }
        } catch (IOException error) {
            // The player cancels requests when the pane is closed; that is normal.
        } finally {
            exchange.close();
        }
    }

    /** Returns {@code [start, end]} or null when the range is unsatisfiable. */
    private static long[] parseRange(String header, long total) {
        String spec = header.substring("bytes=".length()).split(",", 2)[0].trim();
        int dash = spec.indexOf('-');
        if (dash < 0) return null;
        String left = spec.substring(0, dash).trim();
        String right = spec.substring(dash + 1).trim();
        try {
            long start;
            long end;
            if (left.isEmpty()) {
                long suffix = Long.parseLong(right);
                if (suffix <= 0) return null;
                start = Math.max(0, total - suffix);
                end = total - 1;
            } else {
                start = Long.parseLong(left);
                end = right.isEmpty() ? total - 1 : Math.min(total - 1, Long.parseLong(right));
            }
            return start <= end && start < total ? new long[]{start, end} : null;
        } catch (NumberFormatException badRange) {
            return null;
        }
    }

    private static String queryValue(String query, String key) {
        if (query == null) return null;
        for (String pair : query.split("&")) {
            int equals = pair.indexOf('=');
            String name = equals < 0 ? pair : pair.substring(0, equals);
            if (!key.equals(name)) continue;
            return equals < 0 ? "" : pair.substring(equals + 1);
        }
        return null;
    }

    private static String extension(Path file) {
        String name = file.getFileName().toString();
        int dot = name.lastIndexOf('.');
        return dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    private static void cors(HttpExchange exchange) {
        exchange.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
        exchange.getResponseHeaders().set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
        exchange.getResponseHeaders().set("Access-Control-Allow-Headers", "Range, Content-Type");
        exchange.getResponseHeaders().set(
                "Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges");
    }
}
