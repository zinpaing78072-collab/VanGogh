package vangogh.localgames;

import io.vavr.collection.List;
import io.vavr.control.Option;

import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;

/**
 * Which live processes are the game a Play press started.
 *
 * <p>A Play press often starts a stub: a {@code .bat} that runs {@code start},
 * a {@code .lnk} the shell resolves, or a launcher that forks the real game and
 * quits. Holding only the started handle reports "not running" the moment the
 * stub exits, although the game itself is live. The durable signal is the
 * game's own executable, which sits inside the row's install folder (or is the
 * exact file Play was told to start).
 *
 * <p>Walking the process table is the only cross-platform way to see a process
 * we no longer hold a handle to. Windows reports the executable path for
 * processes of the same user; a protected or elevated process reports none, and
 * simply cannot be followed without native calls.
 */
final class GameProcess {

    /** A process that started this long before the press still counts as ours. */
    private static final Duration START_SKEW = Duration.ofSeconds(5);

    private GameProcess() {
    }

    /**
     * Every live process that belongs to this launch: one whose executable is
     * the file Play started, or one whose executable sits inside the install
     * folder. Processes that predate the press are somebody else's.
     */
    static List<ProcessHandle> findAll(Path folder, Path executable, Instant launchedAt) {
        long self = ProcessHandle.current().pid();
        return List.ofAll(ProcessHandle.allProcesses()
                .filter(handle -> handle.pid() != self)
                .filter(ProcessHandle::isAlive)
                // One info() snapshot per candidate: start time and command are
                // two OS queries on Windows, and the watcher runs this once a
                // second for as long as a game is live.
                .map(handle -> new Sampled(handle, handle.info()))
                .filter(sample -> startedNoEarlierThan(
                        Option.ofOptional(sample.info().startInstant()).getOrElse((Instant) null),
                        launchedAt))
                .filter(sample -> claims(
                        Option.ofOptional(sample.info().command()).getOrElse(""),
                        folder, executable))
                .map(Sampled::handle)
                .toList());
    }

    /** A process and the one {@link ProcessHandle.Info} probe made for it. */
    private record Sampled(ProcessHandle handle, ProcessHandle.Info info) {
    }

    private static boolean claims(String command, Path folder, Path executable) {
        return !command.isBlank()
                && (inside(folder, command) || sameFile(executable, command));
    }

    /**
     * Whether a process command is the install folder or below it. A sibling
     * whose path merely shares the folder's prefix ({@code C:\Games\Foo} versus
     * {@code C:\Games\Foobar}) is not inside.
     */
    static boolean inside(Path folder, String command) {
        if (folder == null || command == null || command.isBlank()) {
            return false;
        }
        Path file = pathOf(command);
        if (file == null) {
            return false;
        }
        Path root = folder.toAbsolutePath().normalize();
        if (file.startsWith(root)) {
            return true;
        }
        if (!GameInstall.isWindows()) {
            return false;
        }
        String prefix = root.toString().toLowerCase(Locale.ROOT);
        String path = file.toString().toLowerCase(Locale.ROOT);
        return path.equals(prefix) || path.startsWith(prefix + java.io.File.separator);
    }

    /** Whether a process command is the exact file Play started. */
    static boolean sameFile(Path executable, String command) {
        if (executable == null || command == null || command.isBlank()) {
            return false;
        }
        Path file = pathOf(command);
        if (file == null) {
            return false;
        }
        Path wanted = executable.toAbsolutePath().normalize();
        Path found = file.toAbsolutePath().normalize();
        return found.equals(wanted)
                || (GameInstall.isWindows()
                        && found.toString().equalsIgnoreCase(wanted.toString()));
    }

    /** A start time the OS did not report cannot rule the process out. */
    static boolean startedNoEarlierThan(Instant started, Instant launchedAt) {
        return started == null || launchedAt == null
                || !started.isBefore(launchedAt.minus(START_SKEW));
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
