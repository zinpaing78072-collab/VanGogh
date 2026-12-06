package vangogh.home;

import build.krema.core.util.Json;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.vavr.control.Either;
import io.vavr.control.Try;
import vangogh.error.FetchError;

import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * {@code ~/.van-gogh/home-art.json}: the Home set's artwork, keyed
 * {@code form:sourceId}.
 *
 * <p>The set file stores artwork URLs only. This companion keeps the fetched
 * images beside it, so a launch paints complete rails with no network. Entries
 * are data URIs — the exact string the {@code homeArt} stream emits — so the
 * page needs no second decoding path, and a missing or unreadable file is not
 * an error: the stream fills the rails instead.
 *
 * <p>Writes are atomic in the same directory, like {@code home.json}. The
 * controller prunes entries when a new set replaces the old one, so the file
 * only ever holds pictures the current set can show.
 */
public final class HomeArtStore {

    public static final Path DEFAULT_PATH =
            Path.of(System.getProperty("user.home"), ".van-gogh", "home-art.json");

    public static final int VERSION = 1;

    /** A card poster is ~40 KB; anything past this is not one. */
    static final int MAX_URI_CHARS = 1_000_000;

    /** The stored shape; {@code builtAt} names the set the images belong to. */
    record Stored(int version, String builtAt, Map<String, String> art) {}

    private final Path file;
    private final ObjectMapper mapper = Json.mapper();

    public HomeArtStore() {
        this(DEFAULT_PATH);
    }

    public HomeArtStore(Path file) {
        this.file = file;
    }

    /** The usable entries; empty when the file is missing, old or hand-edited. */
    public Map<String, String> load() {
        if (!Files.isRegularFile(file)) {
            return Map.of();
        }
        Stored stored = Try.of(() -> mapper.readValue(
                        Files.readString(file, StandardCharsets.UTF_8), Stored.class))
                .getOrNull();
        if (stored == null || stored.version() != VERSION || stored.art() == null) {
            return Map.of();
        }
        Map<String, String> usable = new LinkedHashMap<>();
        stored.art().forEach((key, uri) -> {
            if (isKey(key) && isImage(uri)) {
                usable.put(key, uri);
            }
        });
        return usable;
    }

    /** Writes the map all-or-nothing; the caller decides what to keep. */
    public Either<FetchError, Map<String, String>> save(String builtAt, Map<String, String> art) {
        Map<String, String> copy = Map.copyOf(art == null ? Map.of() : art);
        return Try.of(() -> {
            Path target = file.toAbsolutePath();
            Path dir = target.getParent();
            if (dir != null) {
                Files.createDirectories(dir);
            }
            Path temp = Files.createTempFile(dir, "home-art.json.", ".tmp");
            Files.writeString(temp,
                    mapper.writerWithDefaultPrettyPrinter().writeValueAsString(
                            new Stored(VERSION, builtAt == null ? "" : builtAt, copy)),
                    StandardCharsets.UTF_8);
            move(temp, target);
            return copy;
        }).toEither().mapLeft(error -> (FetchError) new FetchError.Transport("home-art.json", error));
    }

    /** {@code form:id} — the same key the artwork stream uses. */
    private static boolean isKey(String key) {
        if (key == null) {
            return false;
        }
        int colon = key.indexOf(':');
        return colon > 0
                && colon < key.length() - 1
                && HomeSet.FORMS.contains(key.substring(0, colon));
    }

    private static boolean isImage(String uri) {
        return uri != null
                && uri.startsWith("data:image/")
                && uri.length() <= MAX_URI_CHARS;
    }

    private static void move(Path from, Path to) throws java.io.IOException {
        try {
            Files.move(from, to, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (AtomicMoveNotSupportedException e) {
            Files.move(from, to, StandardCopyOption.REPLACE_EXISTING);
        }
    }
}
