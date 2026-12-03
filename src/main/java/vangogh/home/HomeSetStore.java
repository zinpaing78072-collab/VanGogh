package vangogh.home;

import build.krema.core.util.Json;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.vavr.control.Either;
import io.vavr.control.Option;
import io.vavr.control.Try;
import vangogh.error.FetchError;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;

/**
 * {@code ~/.van-gogh/home.json}: the one cached Home set.
 *
 * <p>Reads fall back to the shipped {@code /home/sample-set.json} when the file
 * is missing, corrupt, or written by another version. The sample is read in
 * place; only a successful print writes the user's file, so a first launch
 * never creates state it did not need.
 *
 * <p>Writes are atomic in the same directory (the {@code llm.conf} /
 * {@code theme.conf} pattern), so a crash mid-write cannot leave a half-written
 * set behind.
 */
public final class HomeSetStore {

    public static final Path DEFAULT_PATH =
            Path.of(System.getProperty("user.home"), ".van-gogh", "home.json");

    private static final String SAMPLE_RESOURCE = "/home/sample-set.json";

    private final Path file;
    private final ObjectMapper mapper = Json.mapper();

    public HomeSetStore() {
        this(DEFAULT_PATH);
    }

    public HomeSetStore(Path file) {
        this.file = file;
    }

    /** The stored set when it is valid, otherwise the shipped sample. */
    public Option<HomeSet> load() {
        Option<HomeSet> stored = read(file);
        return stored.isDefined() ? stored : sample();
    }

    /** The shipped fallback; empty only when the resource is missing or broken. */
    public Option<HomeSet> sample() {
        return Try.of(() -> {
            try (InputStream in = HomeSetStore.class.getResourceAsStream(SAMPLE_RESOURCE)) {
                return in == null ? null : mapper.readValue(in, HomeSet.class);
            }
        }).toOption().filter(set -> set != null && set.hasEveryForm());
    }

    /** Writes the set all-or-nothing; an invalid shape is refused before any I/O. */
    public Either<FetchError, HomeSet> save(HomeSet set) {
        if (set == null || !set.hasEveryForm()) {
            return Either.left(new FetchError.BadInput("rows",
                    "a Home set needs one row array per form"));
        }
        HomeSet normalized = set.normalized();
        return Try.of(() -> {
            Path target = file.toAbsolutePath();
            Path dir = target.getParent();
            if (dir != null) {
                Files.createDirectories(dir);
            }
            Path temp = Files.createTempFile(dir, "home.json.", ".tmp");
            Files.writeString(temp,
                    mapper.writerWithDefaultPrettyPrinter().writeValueAsString(normalized),
                    StandardCharsets.UTF_8);
            move(temp, target);
            return normalized;
        }).toEither().mapLeft(error -> (FetchError) new FetchError.Transport("home.json", error));
    }

    private Option<HomeSet> read(Path path) {
        if (!Files.isRegularFile(path)) {
            return Option.none();
        }
        return Try.of(() -> mapper.readValue(Files.readString(path, StandardCharsets.UTF_8), HomeSet.class))
                .toOption()
                .filter(set -> set != null
                        && set.version() == HomeSet.VERSION
                        && set.hasEveryForm());
    }

    private static void move(Path from, Path to) throws java.io.IOException {
        try {
            Files.move(from, to, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (AtomicMoveNotSupportedException e) {
            Files.move(from, to, StandardCopyOption.REPLACE_EXISTING);
        }
    }
}
