package vangogh.localgames;

import io.vavr.control.Either;
import io.vavr.control.Option;
import vangogh.error.FetchError;
import vangogh.storage.model.LocalGame;

import java.io.IOException;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * The install-folder half of My Games: find the game files inside a folder,
 * decide what state a row is in, and launch the recorded file.
 *
 * <p>Detection is deliberately shallow (three levels, a bounded entry count):
 * an install folder is inspected when it is picked or when the page asks for
 * its launch files, not on every launch. A platform's own bundle wins — a
 * macOS {@code .app} is a folder, so it is a candidate rather than something
 * to descend into — and an uninstaller, setup tool or redistributable is never
 * a candidate. The same walk feeds both the single best file (a folder import)
 * and the full picker list (a detail page).
 *
 * <p>Launching is restricted to a file this app may run: one inside the row's
 * folder, a shortcut the user explicitly added, or a platform bundle. The page
 * never sends a path to run; it addresses the row by key and the service
 * launches the executable already recorded in the database.
 */
public final class GameInstall {

    /** How deep under the picked folder an executable may sit. */
    private static final int MAX_DEPTH = 3;
    /** Enough for a game folder, small enough not to stall the UI thread. */
    private static final int MAX_ENTRIES = 4_000;
    /** A picker longer than this is noise, not a choice. */
    private static final int MAX_CANDIDATES = 60;

    private static final Set<String> SKIP_DIRS = Set.of(
            "redist", "_commonredist", "redistributables", "support",
            "documentation", "docs", "manual", "directx", "dotnet", "vcredist");

    private static final Set<String> COMMON_NAMES = Set.of(
            "game", "start", "play", "run", "launch", "launcher", "client");

    private static final List<String> BAD_WORDS = List.of(
            "unins", "uninstall", "setup", "install", "update", "updater",
            "crash", "report", "redist", "dxsetup", "vcredist", "dotnet",
            "directx", "config", "settings", "editor", "benchmark", "tool");

    private static final Set<String> NON_EXECUTABLE_EXTENSIONS = Set.of(
            "dll", "so", "dylib", "pak", "dat", "bin", "json", "ini", "cfg",
            "txt", "md", "pdf", "png", "jpg", "jpeg", "gif", "webp", "ico",
            "ttf", "otf", "wav", "mp3", "ogg", "mp4", "webm", "zip", "rar",
            "7z", "log", "xml", "html", "css", "js", "map");

    private GameInstall() {
    }

    /**
     * The best game file under {@code folder}, or empty when the folder holds
     * no plausible one. The folder itself must already exist.
     */
    public static Option<String> detect(Path folder) {
        return Option.of(candidates(folder).stream().findFirst().orElse(null));
    }

    /**
     * Every launchable file under {@code folder}, best first. The folder's own
     * name, a common launcher name and a shallow position score higher; a
     * shortcut scores below the executable it points at, so a folder that has
     * both still defaults to the game itself.
     */
    public static List<String> candidates(Path folder) {
        if (folder == null || !Files.isDirectory(folder)) {
            return List.of();
        }
        List<Path> found = new ArrayList<>();
        walk(folder, file -> {
            if (isLaunchable(file)) {
                found.add(file);
            }
        });
        return found.stream()
                .filter(file -> score(file, folder) > -500)
                .sorted(Comparator.comparingInt((Path file) -> score(file, folder)).reversed()
                        .thenComparingInt(file -> file.toString().length())
                        .thenComparing(Path::toString))
                .limit(MAX_CANDIDATES)
                .map(GameInstall::absolute)
                .toList();
    }

    /**
     * The first file under {@code folder} whose name matches, used when a
     * dropped file arrives without a path. Bounded like every other walk.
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
     * {@code ready} when the recorded file exists, {@code unlinked} when no
     * folder is chosen, {@code missing} when the folder disappeared, and
     * {@code nofile} when the folder is there but no game file is recorded.
     */
    public static String state(LocalGame row) {
        if (row == null || blank(row.folder())) {
            return "unlinked";
        }
        Path folder = pathOf(row.folder());
        if (folder == null || !Files.isDirectory(folder)) {
            return "missing";
        }
        if (blank(row.executable())) {
            return "nofile";
        }
        Path executable = pathOf(row.executable());
        if (executable == null || !Files.exists(executable)) {
            return "nofile";
        }
        return "ready";
    }

    /**
     * Checks one page-supplied launch file: it must exist and be either inside
     * the install folder, a Windows shortcut, or a macOS application bundle.
     * The returned path is absolute and normalised.
     */
    public static Either<FetchError, Path> validate(Path folder, String rawPath) {
        Path file = pathOf(rawPath);
        if (file == null) {
            return Either.left(new FetchError.BadInput("game", "That launch file is not readable."));
        }
        if (!Files.exists(file)) {
            return Either.left(new FetchError.BadInput("game", "That file is gone: " + file));
        }
        String name = nameOf(file).toLowerCase(Locale.ROOT);
        boolean bundle = Files.isDirectory(file) && name.endsWith(".app");
        boolean shortcut = isWindows() && name.endsWith(".lnk");
        if (Files.isDirectory(file) && !bundle) {
            return Either.left(new FetchError.BadInput("game", "Choose a game file, not a folder."));
        }
        if (!bundle && !shortcut && !inside(folder, file)) {
            return Either.left(new FetchError.BadInput(
                    "game", "Choose a game file inside the install folder, or a shortcut."));
        }
        if (!bundle && !shortcut && !isLaunchable(file)) {
            return Either.left(new FetchError.BadInput(
                    "game", "That file does not look like a game launcher."));
        }
        return Either.right(file);
    }

    /**
     * Starts the recorded game file with the install folder as its working
     * directory. The path comes from the database, never from the page. A file
     * outside the folder is accepted only when it is listed in
     * {@code extraPaths}, which is the row's saved launch files.
     *
     * <p>The returned process is the caller's handle for playtime tracking; a
     * launcher that exits early hands tracking to the game's own process, which
     * the caller follows inside the install folder.
     */
    public static Either<FetchError, Process> launch(LocalGame row, Collection<String> extraPaths) {
        String state = state(row);
        if (!"ready".equals(state)) {
            String reason = switch (state) {
                case "unlinked" -> "Link a game folder first.";
                case "missing" -> "The linked folder is gone. Re-link it.";
                default -> "No game file was found in this folder.";
            };
            return Either.left(new FetchError.BadInput("game", reason));
        }
        Path folder = pathOf(row.folder());
        Path executable = pathOf(row.executable());
        if (folder == null || executable == null) {
            return Either.left(new FetchError.BadInput("game", "The install path is not readable."));
        }
        if (!inside(folder, executable) && !listed(executable, extraPaths)) {
            return Either.left(new FetchError.BadInput(
                    "game", "The game file sits outside its install folder."));
        }
        try {
            return Either.right(new ProcessBuilder(commandFor(executable))
                    .directory(folder.toFile())
                    .start());
        } catch (IOException error) {
            return Either.left(new FetchError.Transport("game.launch", error));
        }
    }

    // -------------------------------------------------------------- detection

    /** One bounded walk that reports launch files and stops at the caps. */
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
                            String name = nameOf(dir);
                            if (name.startsWith(".") || SKIP_DIRS.contains(name.toLowerCase(Locale.ROOT))) {
                                return FileVisitResult.SKIP_SUBTREE;
                            }
                            if (name.toLowerCase(Locale.ROOT).endsWith(".app")) {
                                if (isLaunchable(dir)) {
                                    visit.accept(dir);
                                }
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

    private static boolean isLaunchable(Path file) {
        String name = nameOf(file);
        String lower = name.toLowerCase(Locale.ROOT);
        if (lower.startsWith("unins") || badWord(lower)) {
            return false;
        }
        if (isWindows()) {
            return lower.endsWith(".exe") || lower.endsWith(".bat")
                    || lower.endsWith(".cmd") || lower.endsWith(".lnk");
        }
        if (isMac()) {
            return lower.endsWith(".app") || (Files.isExecutable(file) && !knownData(lower));
        }
        if (lower.endsWith(".appimage") || lower.endsWith(".sh") || lower.endsWith(".x86_64")) {
            return true;
        }
        return Files.isExecutable(file) && !lower.contains(".")
                && !NON_EXECUTABLE_EXTENSIONS.contains(extensionOf(lower));
    }

    private static int score(Path file, Path root) {
        String name = nameOf(file).toLowerCase(Locale.ROOT);
        String normalized = normalize(name);
        String folder = normalize(nameOf(root));
        int score = 0;
        if (!folder.isEmpty() && normalized.equals(folder)) {
            score += 100;
        }
        if (COMMON_NAMES.contains(normalized)) {
            score += 50;
        }
        if (name.endsWith(".app")) {
            score += 80;
        }
        if (name.endsWith(".appimage")) {
            score += 70;
        }
        if (name.endsWith(".lnk")) {
            // A shortcut is a valid pick, but the file it points at is better.
            score -= 20;
        }
        if (badWord(name)) {
            score -= 1_000;
        }
        int depth = root.relativize(file).getNameCount() - 1;
        return score - Math.max(0, depth) * 10;
    }

    private static boolean badWord(String name) {
        for (String word : BAD_WORDS) {
            if (name.contains(word)) {
                return true;
            }
        }
        return false;
    }

    private static boolean knownData(String name) {
        return NON_EXECUTABLE_EXTENSIONS.contains(extensionOf(name));
    }

    // ---------------------------------------------------------------- launch

    private static List<String> commandFor(Path executable) {
        String name = nameOf(executable).toLowerCase(Locale.ROOT);
        if (isMac()) {
            return name.endsWith(".app")
                    ? List.of("open", executable.toString())
                    : List.of(executable.toString());
        }
        if (isWindows()) {
            if (name.endsWith(".lnk")) {
                // Shell resolution is the only way to run a shortcut; Windows
                // resolves the link, its arguments and its working directory.
                return List.of("cmd.exe", "/c", "start", "", executable.toString());
            }
            return name.endsWith(".bat") || name.endsWith(".cmd")
                    ? List.of("cmd.exe", "/c", executable.toString())
                    : List.of(executable.toString());
        }
        return name.endsWith(".sh")
                ? List.of("/bin/sh", executable.toString())
                : List.of(executable.toString());
    }

    // ----------------------------------------------------------------- helpers

    private static boolean listed(Path executable, Collection<String> extraPaths) {
        if (extraPaths == null) {
            return false;
        }
        for (String extra : extraPaths) {
            Path path = pathOf(extra);
            if (path != null && path.equals(executable)) {
                return true;
            }
        }
        return false;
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

    static boolean isWindows() {
        return System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("win");
    }

    private static boolean isMac() {
        return System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("mac");
    }

    private static String normalize(String value) {
        return value == null ? "" : value.replaceAll("[^a-z0-9]", "");
    }

    private static String extensionOf(String name) {
        int dot = name.lastIndexOf('.');
        return dot < 0 ? "" : name.substring(dot + 1);
    }

    private static String nameOf(Path path) {
        return path.getFileName() == null ? "" : path.getFileName().toString();
    }

    private static boolean blank(String value) {
        return value == null || value.isBlank();
    }

    private static Path pathOf(String raw) {
        try {
            return Path.of(raw).toAbsolutePath().normalize();
        } catch (RuntimeException badPath) {
            return null;
        }
    }
}
