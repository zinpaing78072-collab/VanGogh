package vangogh.theme;

import io.vavr.control.Either;
import io.vavr.control.Try;
import vangogh.error.FetchError;

import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Per-theme backdrop tuning — brightness and blur — stored as
 * {@code ~/.van-gogh/backdrop.conf}, one line per tuned theme:
 *
 * <pre>liquidneon = 1.0, 4.0</pre>
 *
 * <p>Kept apart from {@code theme.conf} on purpose: saving a skin rewrites that
 * file whole, and a backdrop preference for every other skin must survive it.
 * Like the other {@code .conf} files this one is read leniently (a hand-edited
 * line is skipped, not fatal) and written atomically. Values are clamped at the
 * boundary — a range input and a hand edit both land here.
 *
 * <p>Only themes in {@link ThemeConfig#KNOWN} are stored; an unknown id never
 * paints, so it is dropped on read and rejected on save.
 */
public record BackdropConfig(Map<String, Tuning> tunings) {

    /** The two knobs the header control exposes, already inside their bounds. */
    public record Tuning(double brightness, double blur) {

        public static final double MIN_BRIGHTNESS = 0.5;
        public static final double MAX_BRIGHTNESS = 1.5;
        public static final double MAX_BLUR = 16.0;

        /** The untouched theme: no grade added on top of the skin's own. */
        public static final Tuning DEFAULT = new Tuning(1.0, 0.0);

        public Tuning {
            brightness = clamp(brightness, MIN_BRIGHTNESS, MAX_BRIGHTNESS, 1.0);
            blur = clamp(blur, 0, MAX_BLUR, 0.0);
        }

        private static double clamp(double value, double min, double max, double fallback) {
            if (!Double.isFinite(value)) {
                return fallback;
            }
            return Math.min(max, Math.max(min, value));
        }
    }

    /** One theme's tuning as it travels in the load/save reply. */
    public record Entry(String theme, double brightness, double blur) {}

    public static final Path CONFIG_PATH =
            Path.of(System.getProperty("user.home"), ".van-gogh", "backdrop.conf");

    public static BackdropConfig read(Path file) {
        Map<String, Tuning> parsed = new LinkedHashMap<>();
        List<String> lines = Try.of(() -> Files.readAllLines(file, StandardCharsets.UTF_8))
                .getOrElse(List.of());
        for (String line : lines) {
            Line entry = parse(line);
            if (entry != null) {
                parsed.put(entry.theme(), entry.tuning());
            }
        }
        return new BackdropConfig(parsed);
    }

    /** This theme's tuning, or the untouched default. */
    public Tuning of(String theme) {
        return tunings.getOrDefault(theme, Tuning.DEFAULT);
    }

    /** Every known theme, defaults filled in, in registry order. */
    public List<Entry> entries() {
        return ThemeConfig.known().stream()
                .map(choice -> {
                    Tuning tuning = of(choice.id());
                    return new Entry(choice.id(), tuning.brightness(), tuning.blur());
                })
                .toList();
    }

    public BackdropConfig with(String theme, double brightness, double blur) {
        Map<String, Tuning> next = new LinkedHashMap<>(tunings);
        next.put(theme, new Tuning(brightness, blur));
        return new BackdropConfig(next);
    }

    public Either<FetchError, BackdropConfig> save(Path file) {
        for (String theme : tunings.keySet()) {
            if (!ThemeConfig.isKnown(theme)) {
                return Either.left(new FetchError.BadInput("theme", "unknown theme: " + theme));
            }
        }
        return write(file).map(ignored -> this);
    }

    /** Atomic replace in the same directory, like every other preference file. */
    private Either<FetchError, Path> write(Path file) {
        return Try.of(() -> {
            Path target = file.toAbsolutePath();
            Path dir = target.getParent();
            if (dir != null) {
                Files.createDirectories(dir);
            }
            Path temp = Files.createTempFile(dir, "backdrop.conf.", ".tmp");
            Files.writeString(temp, render(), StandardCharsets.UTF_8);
            move(temp, target);
            return target;
        }).toEither().mapLeft(error -> (FetchError) new FetchError.Transport("backdrop.conf", error));
    }

    private String render() {
        StringBuilder text = new StringBuilder("""
                # VanGogh backdrop tuning — written by the header control.
                # One theme per line: brightness (%.1f–%.1f), blur px (0–%.0f).
                """.formatted(Tuning.MIN_BRIGHTNESS, Tuning.MAX_BRIGHTNESS, Tuning.MAX_BLUR));
        for (ThemeConfig.Choice choice : ThemeConfig.known()) {
            Tuning tuning = tunings.get(choice.id());
            if (tuning == null || tuning.equals(Tuning.DEFAULT)) {
                continue;
            }
            text.append(choice.id())
                    .append(" = ").append(tuning.brightness())
                    .append(", ").append(tuning.blur())
                    .append('\n');
        }
        return text.toString();
    }

    private static void move(Path from, Path to) throws java.io.IOException {
        try {
            Files.move(from, to, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (AtomicMoveNotSupportedException e) {
            Files.move(from, to, StandardCopyOption.REPLACE_EXISTING);
        }
    }

    private record Line(String theme, Tuning tuning) {}

    private static Line parse(String line) {
        String stripped = line.strip();
        if (!stripped.isEmpty() && stripped.charAt(0) == '\uFEFF') {
            stripped = stripped.substring(1).strip();
        }
        if (stripped.isEmpty() || stripped.startsWith("#") || stripped.startsWith(";")) {
            return null;
        }
        int equals = stripped.indexOf('=');
        if (equals <= 0) {
            return null;
        }
        String theme = stripped.substring(0, equals).strip();
        String[] values = stripped.substring(equals + 1).split(",");
        if (!ThemeConfig.isKnown(theme) || values.length != 2) {
            return null;
        }
        return Try.of(() -> new Line(theme, new Tuning(
                        Double.parseDouble(values[0].strip()),
                        Double.parseDouble(values[1].strip()))))
                .getOrElse((Line) null);
    }
}
