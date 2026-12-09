package vangogh.searches;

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
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * {@code ~/.van-gogh/searches.json}: every saved search, cards and artwork in
 * one file.
 *
 * <p>The Home set keeps its artwork in a companion file because a print
 * replaces the whole set. Saved searches are independent records that grow and
 * shrink one at a time, so keeping each entry whole — shelves plus its own art
 * map — makes a save one atomic write and a load one read. A missing, corrupt
 * or older file simply reads as "no saved searches": none of it is launch
 * state, so there is nothing to fall back to.
 *
 * <p>Writes are atomic in the same directory, like {@code home.json}.
 */
public final class SavedSearchStore {

    public static final Path DEFAULT_PATH =
            Path.of(System.getProperty("user.home"), ".van-gogh", "searches.json");

    public static final int VERSION = 1;

    /** The stored shape; one version guards every entry in the file. */
    record Stored(int version, List<SavedSearch> searches) {}

    private final Path file;
    private final ObjectMapper mapper = Json.mapper();

    public SavedSearchStore() {
        this(DEFAULT_PATH);
    }

    public SavedSearchStore(Path file) {
        this.file = file;
    }

    /** The usable entries, in save order; empty when the file is unreadable. */
    public List<SavedSearch> load() {
        if (!Files.isRegularFile(file)) {
            return List.of();
        }
        Stored stored = Try.of(() -> mapper.readValue(
                        Files.readString(file, StandardCharsets.UTF_8), Stored.class))
                .getOrNull();
        if (stored == null || stored.version() != VERSION || stored.searches() == null) {
            return List.of();
        }
        // A hand-edited id could repeat. The last row wins rather than the
        // page seeing two entries with one identity.
        Map<String, SavedSearch> byId = new LinkedHashMap<>();
        for (SavedSearch entry : stored.searches()) {
            if (entry != null && entry.usable()) {
                byId.put(entry.id(), entry);
            }
        }
        return List.copyOf(byId.values());
    }

    /**
     * Writes the whole list all-or-nothing. An invalid entry is refused before
     * any I/O, so a half-shaped saved search can never reach the page.
     */
    public Either<FetchError, List<SavedSearch>> save(List<SavedSearch> searches) {
        List<SavedSearch> copy = searches == null ? List.of() : List.copyOf(searches);
        for (SavedSearch entry : copy) {
            if (entry == null || !entry.usable()) {
                return Either.left(new FetchError.BadInput("searches",
                        "every saved search needs a name and the shelves it claims"));
            }
        }
        return Try.of(() -> {
            Path target = file.toAbsolutePath();
            Path dir = target.getParent();
            if (dir != null) {
                Files.createDirectories(dir);
            }
            Path temp = Files.createTempFile(dir, "searches.json.", ".tmp");
            Files.writeString(temp,
                    mapper.writerWithDefaultPrettyPrinter().writeValueAsString(
                            new Stored(VERSION, new ArrayList<>(copy))),
                    StandardCharsets.UTF_8);
            move(temp, target);
            return copy;
        }).toEither().mapLeft(error -> (FetchError) new FetchError.Transport("searches.json", error));
    }

    private static void move(Path from, Path to) throws java.io.IOException {
        try {
            Files.move(from, to, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (AtomicMoveNotSupportedException e) {
            Files.move(from, to, StandardCopyOption.REPLACE_EXISTING);
        }
    }
}
