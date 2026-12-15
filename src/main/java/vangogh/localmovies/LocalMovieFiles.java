package vangogh.localmovies;

import io.vavr.control.Either;
import io.vavr.control.Option;
import vangogh.error.FetchError;
import vangogh.storage.model.LocalMovie;

import java.io.IOException;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * The video half of My Movies: find the videos inside a folder, decide what
 * state a row is in, and validate one page-supplied path.
 *
 * <p>A film library usually looks like {@code Title (Year)/Title.mkv}, so the
 * walk is deeper than My Games' install scan but still bounded: four levels and
 * a capped entry count, so a picked drive root cannot freeze the UI thread.
 * Hidden folders are skipped, and only playable containers count.
 *
 * <p>A row may be a folder import or a single picked file. A folder row stores
 * the folder plus the selected video; a single-file row stores only the file,
 * so its picker cannot grow into every video beside it. Nothing is copied.
 */
public final class LocalMovieFiles {

    /** How deep under a picked folder a video may sit. */
    private static final int MAX_DEPTH = 4;
    /** Enough for a film library, small enough not to stall a click. */
    private static final int MAX_ENTRIES = 6_000;
    /** A picker longer than this is noise, not a choice. */
    private static final int MAX_CANDIDATES = 300;

    /** Containers the webview's video element can usually play. */
    private static final Set<String> EXTENSIONS = Set.of(
            "mp4", "m4v", "mov", "webm", "ogv", "mkv", "avi",
            "wmv", "mpg", "mpeg", "m2ts", "ts");

    private static final Set<String> SKIP_DIRS = Set.of(
            "node_modules", "$recycle.bin", "system volume information",
            "appdata", ".git", ".svn");

    private LocalMovieFiles() {
    }

    /** The best video under {@code folder}, or empty when there is none. */
    public static Option<String> detect(Path folder) {
        return Option.of(candidates(folder).stream().findFirst().orElse(null));
    }

    /**
     * Every video under {@code folder}, shallow and alphabetical first. The
     * shorter path wins ties, so the film at the root is recommended over a
     * trailer buried in an "extras" subfolder.
     */
    public static List<String> candidates(Path folder) {
        if (folder == null || !Files.isDirectory(folder)) {
            return List.of();
        }
        List<Path> found = new ArrayList<>();
        walk(folder, file -> {
            if (isVideo(file)) {
                found.add(file);
            }
        });
        return found.stream()
                .sorted(Comparator.comparingInt((Path file) -> depth(folder, file))
                        .thenComparingInt(file -> file.toString().length())
                        .thenComparing(Path::toString, String.CASE_INSENSITIVE_ORDER))
                .limit(MAX_CANDIDATES)
                .map(LocalMovieFiles::absolute)
                .toList();
    }

    /** One bounded walk that reports videos; anything unreadable is skipped. */
    private static void walk(Path folder, java.util.function.Consumer<Path> visit) {
        int[] seen = {0};
        try {
            Files.walkFileTree(folder, java.util.EnumSet.noneOf(java.nio.file.FileVisitOption.class),
                    MAX_DEPTH, new SimpleFileVisitor<>() {
                        @Override
                        public FileVisitResult preVisitDirectory(Path dir, BasicFileAttributes attrs) {
                            if (++seen[0] > MAX_ENTRIES) {
                                return FileVisitResult.TERMINATE;
                            }
                            if (dir.equals(folder)) {
                                return FileVisitResult.CONTINUE;
                            }
                            String name = nameOf(dir).toLowerCase(Locale.ROOT);
                            if (name.startsWith(".") || SKIP_DIRS.contains(name)) {
                                return FileVisitResult.SKIP_SUBTREE;
                            }
                            return FileVisitResult.CONTINUE;
                        }

                        @Override
                        public FileVisitResult visitFile(Path file, BasicFileAttributes attrs) {
                            if (++seen[0] > MAX_ENTRIES) {
                                return FileVisitResult.TERMINATE;
                            }
                            if (attrs.isRegularFile()) {
                                visit.accept(file);
                            }
                            return FileVisitResult.CONTINUE;
                        }

                        @Override
                        public FileVisitResult visitFileFailed(Path file, IOException error) {
                            // A permission-denied subfolder must not abort the link.
                            return FileVisitResult.CONTINUE;
                        }
                    });
        } catch (IOException unreadable) {
            // Whatever was found before the failure is still a usable answer.
        }
    }

    /**
     * {@code ready} when the recorded video exists, {@code unlinked} when
     * neither a folder nor a file is chosen, {@code missing} when the folder is
     * gone, and {@code nofile} when the folder is there but no readable video
     * is recorded.
     */
    public static String state(LocalMovie row) {
        if (row == null) {
            return "unlinked";
        }
        Path folder = pathOf(row.folder());
        if (!blank(row.folder()) && (folder == null || !Files.isDirectory(folder))) {
            return "missing";
        }
        if (blank(row.folder()) && blank(row.file())) {
            return "unlinked";
        }
        Path file = pathOf(row.file());
        if (file == null || !Files.isRegularFile(file) || !isVideo(file)) {
            return "nofile";
        }
        return "ready";
    }

    /**
     * Checks one video path against a row's folder. A file must exist, be a
     * playable container and, when a folder is given, sit inside it.
     */
    public static Either<FetchError, Path> validate(Path folder, String rawPath) {
        Path file = pathOf(rawPath);
        if (file == null) {
            return Either.left(new FetchError.BadInput("movie", "That video is not readable."));
        }
        if (!Files.isRegularFile(file)) {
            return Either.left(new FetchError.BadInput("movie", "That file is gone: " + file));
        }
        if (!isVideo(file)) {
            return Either.left(new FetchError.BadInput("movie", "Choose a video file."));
        }
        if (folder != null && !inside(folder, file)) {
            return Either.left(new FetchError.BadInput(
                    "movie", "Choose a video inside the linked folder."));
        }
        return Either.right(file);
    }

    /** Validates one standalone video: it exists and is a known container. */
    public static Either<FetchError, Path> singleFile(String rawPath) {
        return validate(null, rawPath);
    }

    public static boolean isVideo(Path file) {
        return file != null && EXTENSIONS.contains(extension(file));
    }

    /** A display title from a video file name: no extension, underscores spaced. */
    public static String titleOf(Path file) {
        String name = nameOf(file);
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String title = base.replace('_', ' ').replaceAll("\\s+", " ").trim();
        return title.isEmpty() ? "Untitled movie" : title;
    }

    /** A picker label: relative inside the folder, or the bare name. */
    public static String relativeLabel(Path folder, Path file) {
        if (folder != null) {
            try {
                return folder.relativize(file).toString().replace('\\', '/');
            } catch (IllegalArgumentException differentRoot) {
                // Fall through to the file name.
            }
        }
        return nameOf(file);
    }

    /**
     * The paths in natural order, so "Episode 2" sorts before "Episode 10".
     * The file name leads and the full path breaks a tie, which keeps two
     * same-named episodes in different folders stable. Callers pass overlapping
     * sets (the folder's videos, the recorded file, the stored episodes), so a
     * path seen twice counts once; otherwise the ordinal numbering would skip.
     */
    public static java.util.List<String> naturalOrder(java.util.Collection<String> paths) {
        java.util.Map<String, String> unique = new java.util.LinkedHashMap<>();
        for (String raw : paths) {
            Path path = pathOf(raw);
            String absolute = path == null ? (raw == null ? "" : raw.trim()) : path.toString();
            if (!absolute.isEmpty()) {
                unique.putIfAbsent(absolute.toLowerCase(Locale.ROOT), absolute);
            }
        }
        java.util.List<String> sorted = new ArrayList<>(unique.values());
        sorted.sort(NATURAL_ORDER);
        return sorted;
    }

    private static final Comparator<String> NATURAL_ORDER = (left, right) -> {
        Path leftPath = pathOf(left);
        Path rightPath = pathOf(right);
        String leftName = leftPath == null ? left : nameOf(leftPath);
        String rightName = rightPath == null ? right : nameOf(rightPath);
        int byName = compareNatural(leftName, rightName);
        return byName != 0 ? byName : compareNatural(left, right);
    };

    /** Case-insensitive comparison that reads digit runs as numbers. */
    public static int compareNatural(String left, String right) {
        int i = 0;
        int j = 0;
        while (i < left.length() && j < right.length()) {
            char a = left.charAt(i);
            char b = right.charAt(j);
            if (Character.isDigit(a) && Character.isDigit(b)) {
                int aEnd = i;
                while (aEnd < left.length() && Character.isDigit(left.charAt(aEnd))) {
                    aEnd++;
                }
                int bEnd = j;
                while (bEnd < right.length() && Character.isDigit(right.charAt(bEnd))) {
                    bEnd++;
                }
                java.math.BigInteger aNumber = new java.math.BigInteger(left.substring(i, aEnd));
                java.math.BigInteger bNumber = new java.math.BigInteger(right.substring(j, bEnd));
                int byNumber = aNumber.compareTo(bNumber);
                if (byNumber != 0) {
                    return byNumber;
                }
                i = aEnd;
                j = bEnd;
                continue;
            }
            int byChar = Character.compare(Character.toLowerCase(a), Character.toLowerCase(b));
            if (byChar != 0) {
                return byChar;
            }
            i++;
            j++;
        }
        return Integer.compare(left.length() - i, right.length() - j);
    }

    /** The videos a folder still has, in display order, de-duplicated. */
    public static List<String> merge(java.util.Collection<String> paths) {
        LinkedHashSet<String> unique = new LinkedHashSet<>();
        for (String raw : paths) {
            Path file = pathOf(raw);
            if (file != null && isVideo(file)) {
                unique.add(absolute(file));
            }
        }
        return List.copyOf(unique);
    }

    // ----------------------------------------------------------------- helpers

    private static String extension(Path file) {
        String name = nameOf(file);
        int dot = name.lastIndexOf('.');
        return dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    private static int depth(Path folder, Path file) {
        try {
            return Math.max(0, folder.relativize(file).getNameCount() - 1);
        } catch (IllegalArgumentException differentRoot) {
            return MAX_DEPTH;
        }
    }

    private static boolean inside(Path folder, Path file) {
        return folder != null && file != null && file.normalize().startsWith(folder.normalize());
    }

    private static String absolute(Path file) {
        return file.toAbsolutePath().normalize().toString();
    }

    public static String nameOf(Path path) {
        return path == null || path.getFileName() == null ? "" : path.getFileName().toString();
    }

    private static boolean blank(String value) {
        return value == null || value.isBlank();
    }

    private static Path pathOf(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return Path.of(raw).toAbsolutePath().normalize();
        } catch (RuntimeException badPath) {
            return null;
        }
    }
}
