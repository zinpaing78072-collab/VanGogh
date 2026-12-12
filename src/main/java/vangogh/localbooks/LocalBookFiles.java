package vangogh.localbooks;

import io.vavr.control.Either;
import io.vavr.control.Option;
import vangogh.error.FetchError;
import vangogh.storage.model.LocalBook;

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
 * The PDF half of My Books: find the PDFs inside a folder, decide what state a
 * row is in, and validate one page-supplied path.
 *
 * <p>Books often sit a few folders deep (Author / Series / Title.pdf), so the
 * walk is deeper than My Games' install scan but still bounded: four levels and
 * a capped entry count, so a picked home directory cannot freeze the UI thread.
 * Hidden folders are skipped, and only {@code .pdf} files count.
 *
 * <p>A row may be a folder import or a single picked file. A folder row stores
 * the folder plus the selected PDF; a single-file row stores only the file, so
 * its picker cannot grow into every PDF beside it. Nothing is copied.
 */
public final class LocalBookFiles {

    /** How deep under a picked folder a PDF may sit. */
    private static final int MAX_DEPTH = 4;
    /** Enough for a library folder, small enough not to stall a click. */
    private static final int MAX_ENTRIES = 6_000;
    /** A picker longer than this is noise, not a choice. */
    private static final int MAX_CANDIDATES = 300;

    private static final Set<String> SKIP_DIRS = Set.of(
            "node_modules", "$recycle.bin", "system volume information",
            "appdata", "library", ".git", ".svn");

    private LocalBookFiles() {
    }

    /** The best PDF under {@code folder}, or empty when there is none. */
    public static Option<String> detect(Path folder) {
        return Option.of(candidates(folder).stream().findFirst().orElse(null));
    }

    /**
     * Every PDF under {@code folder}, shallow and alphabetical first. The
     * shorter path wins ties, so a book at the root is recommended over a copy
     * buried in an "old" subfolder.
     */
    public static List<String> candidates(Path folder) {
        if (folder == null || !Files.isDirectory(folder)) {
            return List.of();
        }
        List<Path> found = new ArrayList<>();
        walk(folder, file -> {
            if (isPdf(file)) {
                found.add(file);
            }
        });
        return found.stream()
                .sorted(Comparator.comparingInt((Path file) -> depth(folder, file))
                        .thenComparingInt(file -> file.toString().length())
                        .thenComparing(Path::toString, String.CASE_INSENSITIVE_ORDER))
                .limit(MAX_CANDIDATES)
                .map(LocalBookFiles::absolute)
                .toList();
    }

    /** One bounded walk that reports PDFs; anything unreadable is skipped. */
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
     * The first PDF under {@code folder} whose name matches, used when a
     * dropped file arrives without a path.
     */
    public static Option<String> findByName(Path folder, String fileName) {
        if (folder == null || !Files.isDirectory(folder) || blank(fileName)) {
            return Option.none();
        }
        String wanted = baseName(fileName);
        List<String> matches = new ArrayList<>();
        walk(folder, file -> {
            if (matches.isEmpty() && nameOf(file).equalsIgnoreCase(wanted)) {
                matches.add(absolute(file));
            }
        });
        return Option.of(matches.stream().findFirst().orElse(null));
    }

    /**
     * {@code ready} when the recorded PDF exists, {@code unlinked} when neither
     * a folder nor a file is chosen, {@code missing} when the folder is gone,
     * and {@code nofile} when the folder is there but no readable PDF is
     * recorded.
     */
    public static String state(LocalBook row) {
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
        if (file == null || !Files.isRegularFile(file) || !isPdf(file)) {
            return "nofile";
        }
        return "ready";
    }

    /**
     * Checks one PDF path against a row's folder. A file must exist, end in
     * {@code .pdf} and, when a folder is given, sit inside it.
     */
    public static Either<FetchError, Path> validate(Path folder, String rawPath) {
        Path file = pathOf(rawPath);
        if (file == null) {
            return Either.left(new FetchError.BadInput("book", "That PDF is not readable."));
        }
        if (!Files.isRegularFile(file)) {
            return Either.left(new FetchError.BadInput("book", "That file is gone: " + file));
        }
        if (!isPdf(file)) {
            return Either.left(new FetchError.BadInput("book", "Choose a PDF file."));
        }
        if (folder != null && !inside(folder, file)) {
            return Either.left(new FetchError.BadInput(
                    "book", "Choose a PDF inside the linked folder."));
        }
        return Either.right(file);
    }

    /** Validates one standalone PDF: it exists and is a {@code .pdf}. */
    public static Either<FetchError, Path> singleFile(String rawPath) {
        return validate(null, rawPath);
    }

    public static boolean isPdf(Path file) {
        if (file == null) {
            return false;
        }
        String name = nameOf(file).toLowerCase(Locale.ROOT);
        return name.endsWith(".pdf");
    }

    /** A display title from a PDF file name: no extension, underscores spaced. */
    public static String titleOf(Path file) {
        String name = nameOf(file);
        int dot = name.toLowerCase(Locale.ROOT).lastIndexOf(".pdf");
        String base = dot > 0 ? name.substring(0, dot) : name;
        String title = base.replace('_', ' ').replaceAll("\\s+", " ").trim();
        return title.isEmpty() ? "Untitled book" : title;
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

    /** The PDFs a folder still has, in display order, de-duplicated. */
    public static List<String> merge(java.util.Collection<String> paths) {
        LinkedHashSet<String> unique = new LinkedHashSet<>();
        for (String raw : paths) {
            Path file = pathOf(raw);
            if (file != null && isPdf(file)) {
                unique.add(absolute(file));
            }
        }
        return List.copyOf(unique);
    }

    // ----------------------------------------------------------------- helpers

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

    private static String baseName(String raw) {
        String value = raw == null ? "" : raw.strip();
        int slash = Math.max(value.lastIndexOf('/'), value.lastIndexOf('\\'));
        return slash >= 0 ? value.substring(slash + 1) : value;
    }

    private static String nameOf(Path path) {
        return path.getFileName() == null ? "" : path.getFileName().toString();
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
