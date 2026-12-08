package vangogh.cache;

import com.google.gson.Gson;
import com.google.gson.reflect.TypeToken;
import io.vavr.control.Option;
import io.vavr.control.Try;

import java.lang.reflect.Type;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * The last successful trending list per form, items and artwork together, so a
 * launch paints a complete grid with no network round-trip.
 *
 * <p>One plain JSON file per form under {@code ~/.van-gogh/trending/}. A cache
 * is disposable: a missing file, unreadable JSON, or an unknown {@link #VERSION}
 * is simply a miss, and a failed write is swallowed — the grid still works, it
 * just starts cold next time. Only the newest request writes; the controllers
 * own that generation check.
 *
 * <p>Writes go to a sibling {@code .tmp} file and are renamed over the target,
 * so a crash mid-write leaves the previous snapshot intact rather than a
 * half-written one.
 */
public final class TrendingCache {

    /** Bump when the stored card shape changes; older files then read as a miss. */
    // 2: games moved from TheGamesDB ids to IGDB ids, so the old snapshot must not paint.
    static final int VERSION = 2;

    private static final Gson GSON = new Gson();

    private final Path directory;

    /** A cache that never reads or writes; the default for tests and headless wiring. */
    public static TrendingCache disabled() {
        return new TrendingCache(null);
    }

    /** The app's cache: {@code ~/.van-gogh/trending}. */
    public static TrendingCache defaults() {
        return open(Path.of(System.getProperty("user.home"), ".van-gogh", "trending"));
    }

    /** A cache rooted at {@code directory}, for tests and custom runs. */
    public static TrendingCache open(Path directory) {
        return new TrendingCache(directory);
    }

    private TrendingCache(Path directory) {
        this.directory = directory;
    }

    /** The card list plus its {@code item id -> data URI} artwork map. */
    public record Snapshot<T>(List<T> items, Map<String, String> artwork) {}

    /** The on-disk shape; version and form guard against a stale or mixed file. */
    private record Stored<T>(int version, String form, long savedAt, List<T> items,
                             Map<String, String> artwork) {}

    /** The last snapshot for {@code form}, or none when there is no usable one. */
    public <T> Option<Snapshot<T>> read(String form, Class<T> itemType) {
        if (directory == null) {
            return Option.none();
        }
        Path file = file(form);
        if (!Files.isRegularFile(file)) {
            return Option.none();
        }
        Type type = TypeToken.getParameterized(Stored.class, itemType).getType();
        return Try.of(() -> {
            Stored<T> stored = GSON.fromJson(
                    Files.readString(file, StandardCharsets.UTF_8), type);
            if (stored == null || stored.version() != VERSION
                    || !form.equals(stored.form()) || stored.items() == null) {
                return Option.<Snapshot<T>>none();
            }
            Map<String, String> art = stored.artwork() == null ? Map.of() : stored.artwork();
            return Option.some(new Snapshot<>(stored.items(), art));
        }).toOption().flatMap(snapshot -> snapshot);
    }

    /**
     * Replaces {@code form}'s snapshot. Best-effort: a failure leaves the old
     * file in place and never propagates to the caller.
     */
    public <T> void write(String form, List<T> items, Map<String, String> artwork) {
        if (directory == null || items == null || items.isEmpty()) {
            return;
        }
        Try.run(() -> {
            Files.createDirectories(directory);
            Stored<T> stored = new Stored<>(VERSION, form, Instant.now().getEpochSecond(),
                    items, artwork == null ? Map.of() : artwork);
            Path target = file(form);
            Path temp = target.resolveSibling(target.getFileName() + ".tmp");
            Files.writeString(temp, GSON.toJson(stored), StandardCharsets.UTF_8,
                    StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING,
                    StandardOpenOption.WRITE);
            try {
                Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE,
                        StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException fallback) {
                Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
            }
        });
    }

    private Path file(String form) {
        return directory.resolve(form + ".json");
    }
}
