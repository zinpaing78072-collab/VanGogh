package vangogh.localgames;

import io.vavr.collection.List;
import io.vavr.control.Either;
import io.vavr.control.Option;
import vangogh.error.FetchError;
import vangogh.storage.Database;
import vangogh.storage.LocalGameRepository;
import vangogh.storage.UserRepository;
import vangogh.storage.model.LocalGame;
import vangogh.storage.model.LocalGameDraft;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

/**
 * My Games: the local game index, the folder picker's link action, the launch
 * file list, and launch.
 *
 * <p>This is the My Music pattern for games, without a media server: a row is
 * metadata plus a reference to an install folder. The folder and the game file
 * are stored as absolute paths and never copied. Adding a catalogue game
 * creates an unlinked row; linking fills the install; launching starts the
 * file recorded on the row with the folder as its working directory.
 *
 * <p>A detail page can list every launchable file found inside the folder and
 * add one from outside it (a Desktop shortcut). The selected file is still the
 * single {@code executable} on the row; the extra paths live in
 * {@code local_game_launch}, so a drop survives a restart without widening
 * what Play may run to an arbitrary page-supplied path.
 *
 * <p>Everything here is synchronous and disk-local, so the controller may call
 * it from the UI thread. Detection is shallow and bounded so a click never
 * walks an entire drive.
 *
 * <p>A launch is tracked in memory: one process at a time across the whole
 * library, so a second game cannot start while one is live, and pressing Play
 * twice cannot start two copies. A virtual watcher adds elapsed time to
 * {@code playtime_seconds} in short intervals and clears the running flag when
 * the game exits or the page stops it. A Play press often runs a stub — a batch
 * that calls {@code start}, a shortcut the shell resolves, a launcher that
 * forks the real game and quits — so the watcher follows the game's own
 * executable inside the install folder instead of trusting only the handle it
 * started.
 */
public final class LocalGameService {

    private static final int MAX_KEY = 512;
    private static final int MAX_TITLE = 300;
    /** How often a running game flushes its elapsed time to the row. */
    private static final long FLUSH_SECONDS = 20;
    /** How often the watcher samples the process table. */
    private static final long POLL_SECONDS = 1;
    /** How long a vanished game is kept before the row returns to Play. */
    private static final long EXIT_SECONDS = 5;
    /** How long a stub may take to hand the game over to its real process. */
    private static final long HANDOFF_SECONDS = 30;

    private final LocalGameRepository games;
    private final long userId;
    /** Launches this app started and has not seen finish, keyed by row key. */
    private final Map<String, Launch> running = new ConcurrentHashMap<>();

    public LocalGameService(Database database) {
        this.games = new LocalGameRepository(database);
        this.userId = new UserRepository(database).local()
                .getOrElseThrow(error -> new IllegalStateException(FetchError.uiMessage(error)))
                .id();
    }

    /** Every row, newest first, with its install state and live running flag. */
    public Either<FetchError, List<LocalGame.View>> list() {
        return games.list(userId).map(rows -> rows.map(row -> row.view(
                GameInstall.state(row), running.containsKey(row.key()))));
    }

    /**
     * Adds a catalogue game as an unlinked row. A duplicate key is a no-op, so
     * the pill can be pressed twice without creating a second row.
     */
    public Either<FetchError, List<LocalGame.View>> add(LocalGameDraft draft) {
        if (draft == null) {
            return Either.left(new FetchError.BadInput("game", "No game to add."));
        }
        String key = clean(draft.key(), MAX_KEY);
        if (key.isEmpty()) {
            return Either.left(new FetchError.BadInput("game", "The game has no catalogue id."));
        }
        String title = clean(draft.title(), MAX_TITLE);
        if (title.isEmpty()) {
            title = "Untitled game";
        }
        LocalGameDraft cleaned = new LocalGameDraft(
                key, title, Math.max(0, draft.year()),
                clean(draft.genre(), MAX_TITLE), clean(draft.coverUrl(), 2_000));
        return games.add(userId, cleaned, null, null, Instant.now().getEpochSecond())
                .flatMap(added -> list());
    }

    /**
     * Adds one install folder as a linked game. The folder name supplies the
     * title and the best game file inside it is recorded; the same folder added
     * twice stays one row because its key is the path.
     */
    public Either<FetchError, List<LocalGame.View>> addFolder(String rawPath) {
        Path folder = folderOrNull(rawPath);
        if (folder == null) {
            return Either.left(new FetchError.BadInput("folder", "Choose a game folder first."));
        }
        if (!Files.isDirectory(folder)) {
            return Either.left(new FetchError.BadInput("folder", "Not a folder: " + folder));
        }
        String path = folder.toString();
        Option<LocalGame> existing = games.byFolder(userId, path).getOrElse(Option.none());
        if (existing.isDefined()) {
            return list();
        }
        String key = "folder:" + path;
        String executable = GameInstall.detect(folder).getOrElse((String) null);
        LocalGameDraft draft = new LocalGameDraft(
                key, prettyTitle(folder), 0, "", "");
        return games.add(userId, draft, path, executable, Instant.now().getEpochSecond())
                .flatMap(added -> list());
    }

    /** Points an existing row at an install folder and detects its game file. */
    public Either<FetchError, List<LocalGame.View>> link(String key, String rawPath) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("game", "No game to link."));
        }
        Path folder = folderOrNull(rawPath);
        if (folder == null) {
            return Either.left(new FetchError.BadInput("folder", "Choose a game folder first."));
        }
        if (!Files.isDirectory(folder)) {
            return Either.left(new FetchError.BadInput("folder", "Not a folder: " + folder));
        }
        String path = folder.toString();
        Option<LocalGame> claimed = games.byFolder(userId, path).getOrElse(Option.none());
        if (claimed.isDefined() && !key.equals(claimed.get().key())) {
            return Either.left(new FetchError.BadInput(
                    "folder", "That folder is already in My Games."));
        }
        String executable = GameInstall.detect(folder).getOrElse((String) null);
        return games.link(userId, key, path, executable)
                .flatMap(changed -> changed == 0
                        ? Either.<FetchError, List<LocalGame.View>>left(
                                new FetchError.BadInput("game", "That game is not in My Games."))
                        : list());
    }

    /**
     * Every launch file the detail may offer: the files detected inside the
     * install folder plus shortcuts the user added, with the selected one
     * flagged. The reply also carries the reloaded library so the page paints
     * the row's recorded file in the same round-trip.
     */
    public Either<FetchError, Launches> launchFiles(String key) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("game", "No game to inspect."));
        }
        return reload(key);
    }

    /**
     * Records one selected launch file. A detected file must sit inside the
     * install folder; a saved extra (a dropped shortcut) may sit outside it.
     */
    public Either<FetchError, Launches> selectExecutable(String key, String rawPath) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("game", "No game to change."));
        }
        return games.find(userId, key).flatMap(found -> found
                .map(row -> choose(row, rawPath)
                        .flatMap(path -> games.setExecutable(userId, key, path.toString()))
                        .flatMap(changed -> changed == 0
                                ? Either.<FetchError, Launches>left(new FetchError.BadInput(
                                        "game", "That game is not in My Games."))
                                : reload(key)))
                .getOrElse(Either.left(new FetchError.BadInput(
                        "game", "That game is not in My Games."))));
    }

    /**
     * Adds one launch file and makes it the selected one. Dropped shortcuts are
     * resolved to their target when the link names one, because the shortcut
     * itself exits the moment Windows resolves it and playtime would stop with
     * it. The shortcut path is kept when no target can be read.
     */
    public Either<FetchError, Launches> addLaunchFile(String key, String rawPath) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("game", "No game to change."));
        }
        return games.find(userId, key).flatMap(found -> found
                .map(row -> {
                    Path folder = folderOrNull(row.folder());
                    if (folder == null || !Files.isDirectory(folder)) {
                        return Either.<FetchError, Path>left(new FetchError.BadInput(
                                "folder", "Link a game folder first."));
                    }
                    return GameInstall.validate(folder, rawPath).map(file -> resolve(file));
                })
                .getOrElse(Either.left(new FetchError.BadInput(
                        "game", "That game is not in My Games.")))
                .flatMap(path -> games.addLaunch(
                                userId, key, path.toString(), Instant.now().getEpochSecond())
                        .flatMap(added -> games.setExecutable(userId, key, path.toString()))
                        .flatMap(changed -> changed == 0
                                ? Either.<FetchError, Launches>left(new FetchError.BadInput(
                                        "game", "That game is not in My Games."))
                                : reload(key))));
    }

    /**
     * Resolves a dropped file when the webview hides its path: look for the
     * same name inside the install folder first, then in the usual Windows
     * shortcut places. Empty means the page should fall back to the native
     * picker.
     */
    public Either<FetchError, Option<String>> resolveDrop(String key, String fileName) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("game", "No game to change."));
        }
        return games.find(userId, key).map(found -> found
                .flatMap(row -> {
                    Path folder = folderOrNull(row.folder());
                    if (folder == null || !Files.isDirectory(folder)) {
                        return Option.<String>none();
                    }
                    return GameInstall.findByName(folder, fileName)
                            .orElse(GameShortcut.findKnown(fileName));
                }));
    }

    /** Drops one row; nothing on disk is touched. */
    public Either<FetchError, List<LocalGame.View>> remove(String key) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("game", "No game to remove."));
        }
        return games.remove(userId, key).flatMap(removed -> list());
    }

    /**
     * Starts one recorded game and returns the reloaded library, so the page
     * paints the running flag and the new last-played stamp in one reply.
     *
     * <p>One live process for the whole library: a second game, or a second
     * press on the same row, is refused even if the page misses the disabled
     * button. The row's stored executable is the only path that can run; a row
     * with no install reports why instead of launching.
     */
    public Either<FetchError, List<LocalGame.View>> play(String key) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("game", "No game to play."));
        }
        // A watcher clears its row within a sample; a press in that gap is a
        // new session, not a second copy of the old one.
        running.entrySet().removeIf(entry -> !entry.getValue().alive());
        Option<String> active = Option.ofOptional(running.keySet().stream().findFirst());
        if (active.isDefined()) {
            String message = active.get().equals(key)
                    ? "This game is already running."
                    : "Another game is already running. Stop it first.";
            return Either.left(new FetchError.BadInput("game", message));
        }
        return games.find(userId, key).flatMap(found -> found
                .map(row -> games.launches(userId, key)
                        .flatMap(extras -> GameInstall.launch(row, extras.toJavaList())
                                .peek(process -> track(row, process))
                                .flatMap(process -> list())))
                .getOrElse(Either.left(new FetchError.BadInput(
                        "game", "That game is not in My Games."))));
    }

    /**
     * Stops the live launch for one row and returns the reloaded library.
     *
     * <p>The row leaves the running set before its processes are killed, so the
     * page can start another game at once. The watcher that owns the launch
     * still flushes the final slice of playtime. A row that this app did not
     * launch is not stopped from here; the page gets one reason line instead.
     */
    public Either<FetchError, List<LocalGame.View>> stop(String key) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("game", "No game to stop."));
        }
        Launch launch = running.get(key);
        if (launch == null) {
            return Either.left(new FetchError.BadInput("game", "That game is not running."));
        }
        running.remove(key, launch);
        stopProcess(launch);
        return list();
    }

    // ------------------------------------------------------------ launch files

    /** Reloads one row, merges its launch files, and returns both. */
    private Either<FetchError, Launches> reload(String key) {
        return games.find(userId, key)
                .flatMap(found -> found
                        .map(row -> filesFor(row).flatMap(files ->
                                list().map(rows -> new Launches(rows, files))))
                        .getOrElse(Either.left(new FetchError.BadInput(
                                "game", "That game is not in My Games."))));
    }

    /** The detected files first (best guess flagged), then added files. */
    private Either<FetchError, List<LaunchFile>> filesFor(LocalGame row) {
        Path folder = folderOrNull(row.folder());
        List<String> detected = folder == null
                ? List.empty()
                : List.ofAll(GameInstall.candidates(folder));
        return games.launches(userId, row.key()).map(custom ->
                merge(row, folder, detected, custom));
    }

    private static List<LaunchFile> merge(LocalGame row, Path folder,
                                          List<String> detected, List<String> custom) {
        Path selected = pathOf(row.executable());
        Path recommended = pathOf(detected.headOption().getOrElse((String) null));
        LinkedHashMap<String, LaunchFile> files = new LinkedHashMap<>();
        for (String candidate : detected) {
            Path path = pathOf(candidate);
            if (path == null || files.containsKey(path.toString())) {
                continue;
            }
            files.put(path.toString(), new LaunchFile(
                    path.toString(), nameOf(path), relativeLabel(folder, path, false),
                    false, path.equals(selected), path.equals(recommended)));
        }
        for (String candidate : custom) {
            Path path = pathOf(candidate);
            if (path == null || files.containsKey(path.toString())) {
                continue;
            }
            files.put(path.toString(), new LaunchFile(
                    path.toString(), nameOf(path), relativeLabel(folder, path, true),
                    true, path.equals(selected), false));
        }
        return List.ofAll(files.values());
    }

    /** A label for the picker: relative inside the folder, parent/name outside. */
    private static String relativeLabel(Path folder, Path file, boolean custom) {
        if (!custom && folder != null) {
            try {
                return folder.relativize(file).toString().replace('\\', '/');
            } catch (IllegalArgumentException differentRoot) {
                // Fall through to the parent form.
            }
        }
        Path parent = file.getParent();
        return parent == null || parent.getFileName() == null
                ? nameOf(file)
                : parent.getFileName() + "/" + nameOf(file);
    }

    /** Accepts a file already saved for the row, or validates a folder file. */
    private Either<FetchError, Path> choose(LocalGame row, String rawPath) {
        Path path = pathOf(rawPath);
        if (path == null) {
            return Either.left(new FetchError.BadInput("game", "That launch file is not readable."));
        }
        Path folder = folderOrNull(row.folder());
        if (folder == null || !Files.isDirectory(folder)) {
            return Either.left(new FetchError.BadInput("folder", "Link a game folder first."));
        }
        if (games.launches(userId, row.key()).getOrElse(List.empty())
                .exists(saved -> path.equals(pathOf(saved)))) {
            return Files.exists(path)
                    ? Either.right(path)
                    : Either.left(new FetchError.BadInput("game", "That file is gone: " + path));
        }
        return GameInstall.validate(folder, rawPath);
    }

    /** A dropped shortcut becomes its target when Windows recorded one. */
    private static Path resolve(Path file) {
        String name = nameOf(file).toLowerCase(Locale.ROOT);
        if (!name.endsWith(".lnk")) {
            return file;
        }
        return GameShortcut.target(file).filter(Files::exists).getOrElse(file);
    }

    // ---------------------------------------------------------------- playtime

    /** Registers the live launch, stamps it, and watches the game's processes. */
    private void track(LocalGame row, Process process) {
        Launch launch = new Launch(process, pathOf(row.folder()), pathOf(row.executable()),
                Instant.now());
        running.put(row.key(), launch);
        games.touchPlayed(userId, row.key(), Instant.now().getEpochSecond());
        Thread.ofVirtual()
                .name("my-games-" + Integer.toHexString(row.key().hashCode()))
                .start(() -> watch(row.key(), launch));
    }

    /**
     * Follows a launch until the game is gone, flushing playtime on the way.
     *
     * <p>The started process may be a stub that exits at once, so liveness is
     * decided by {@link GameProcess}: a live process is the started file itself
     * or runs from inside the install folder. A launch that has not shown a
     * game process yet stays live for {@link #HANDOFF_SECONDS} after the stub
     * exits, because a launcher may need a moment to fork the real game; once
     * the game has been seen, {@link #EXIT_SECONDS} absorbs a close that takes a
     * moment to show up in the process table.
     */
    private void watch(String key, Launch launch) {
        Instant lastFlush = launch.launchedAt();
        try {
            while (running.get(key) == launch) {
                Instant now = Instant.now();
                List<ProcessHandle> found = GameProcess.findAll(
                        launch.folder(), launch.executable(), launch.launchedAt());
                if (launch.root().isAlive() || found.nonEmpty()) {
                    launch.saw(now, found);
                    if (Duration.between(lastFlush, now).getSeconds() >= FLUSH_SECONDS) {
                        lastFlush = flushPlaytime(key, lastFlush, now);
                    }
                } else if (!now.isBefore(launch.deadline())) {
                    break;
                }
                Thread.sleep(TimeUnit.SECONDS.toMillis(POLL_SECONDS));
            }
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } finally {
            flushPlaytime(key, lastFlush, launch.lastSeen());
            // Remove only this launch: a stop followed by a new start must not
            // let the old watcher clear the new process from the running set.
            running.remove(key, launch);
        }
    }

    /**
     * Kills the launch and every process it produced. When the page stops a
     * game the stub is usually long gone, so the processes the watcher recorded
     * are the ones that matter. Each is asked to close first; survivors of a
     * short grace period are killed forcibly.
     */
    private static void stopProcess(Launch launch) {
        LinkedHashMap<Long, ProcessHandle> targets = new LinkedHashMap<>();
        launch.observed().forEach(handle -> targets.putIfAbsent(handle.pid(), handle));
        launch.root().descendants().forEach(handle -> targets.putIfAbsent(handle.pid(), handle));
        targets.putIfAbsent(launch.root().pid(), launch.root().toHandle());

        targets.values().forEach(ProcessHandle::destroy);
        Instant deadline = Instant.now().plusSeconds(2);
        while (Instant.now().isBefore(deadline)
                && targets.values().stream().anyMatch(ProcessHandle::isAlive)) {
            try {
                Thread.sleep(100);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        targets.values().stream()
                .filter(ProcessHandle::isAlive)
                .forEach(ProcessHandle::destroyForcibly);
    }

    /** Adds the elapsed whole seconds to the row and returns the next baseline. */
    private Instant flushPlaytime(String key, Instant from, Instant to) {
        long seconds = Math.max(0, Duration.between(from, to).getSeconds());
        if (seconds > 0) {
            games.addPlaytime(userId, key, seconds);
        }
        return from.plusSeconds(seconds);
    }

    // ---------------------------------------------------------------- helpers

    /** Absolute, normalised folder path, or null when the input is unusable. */
    private static Path folderOrNull(String rawPath) {
        if (rawPath == null || rawPath.isBlank()) {
            return null;
        }
        try {
            return Path.of(rawPath).toAbsolutePath().normalize();
        } catch (RuntimeException badPath) {
            return null;
        }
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

    private static String nameOf(Path path) {
        return path.getFileName() == null ? "" : path.getFileName().toString();
    }

    private static String prettyTitle(Path folder) {
        String name = folder.getFileName() == null ? "" : folder.getFileName().toString();
        String title = name.replace('_', ' ').replaceAll("\\s+", " ").trim();
        return title.isEmpty() ? "Untitled game" : title;
    }

    private static String clean(String value, int max) {
        if (value == null) {
            return "";
        }
        String trimmed = value.strip();
        return trimmed.length() <= max ? trimmed : trimmed.substring(0, max);
    }

    /** The launch file list plus the reloaded library for the same reply. */
    public record Launches(List<LocalGame.View> games, List<LaunchFile> files) {}

    /**
     * One launch: the process started plus the game processes seen since.
     *
     * <p>A stub's handle dies when it hands the game over, so the watcher keeps
     * the handles it matches; Stop closes those even though the process the
     * service started is already gone.
     */
    private static final class Launch {

        private final Process root;
        private final Path folder;
        private final Path executable;
        private final Instant launchedAt;
        private final Set<ProcessHandle> observed = ConcurrentHashMap.newKeySet();
        private volatile Instant lastSeen;
        private volatile boolean gameSeen;

        private Launch(Process root, Path folder, Path executable, Instant launchedAt) {
            this.root = root;
            this.folder = folder;
            this.executable = executable;
            this.launchedAt = launchedAt;
            this.lastSeen = launchedAt;
        }

        private Process root() {
            return root;
        }

        private Path folder() {
            return folder;
        }

        private Path executable() {
            return executable;
        }

        private Instant launchedAt() {
            return launchedAt;
        }

        private Instant lastSeen() {
            return lastSeen;
        }

        /** Records a sample in which the launch was still live. */
        private void saw(Instant now, List<ProcessHandle> found) {
            found.forEach(observed::add);
            lastSeen = now;
            gameSeen |= found.nonEmpty();
        }

        /**
         * When the launch stops reading as running: a seen game gets a short
         * exit grace, a stub that has not handed off yet a longer window.
         */
        private Instant deadline() {
            return lastSeen.plusSeconds(gameSeen ? EXIT_SECONDS : HANDOFF_SECONDS);
        }

        /** Whether the game is live now, for the second-press guard. */
        private boolean alive() {
            if (root.isAlive()) {
                return true;
            }
            List<ProcessHandle> found = GameProcess.findAll(folder, executable, launchedAt);
            found.forEach(observed::add);
            return found.nonEmpty() || Instant.now().isBefore(deadline());
        }

        private Set<ProcessHandle> observed() {
            return observed;
        }
    }
}
