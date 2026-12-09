package vangogh.localmusic;

import io.vavr.collection.List;
import io.vavr.control.Either;
import vangogh.error.FetchError;
import vangogh.storage.Database;
import vangogh.storage.LocalSongRepository;
import vangogh.storage.UserRepository;
import vangogh.storage.model.LocalSong;
import vangogh.storage.model.LocalSongTags;

import java.io.IOException;
import java.nio.file.FileVisitOption;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.attribute.BasicFileAttributes;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.Locale;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Local music library: recursive folder scan, the {@code local_song} index, and
 * the loopback media server the page streams from.
 *
 * <p>A scan walks the chosen folder recursively (following junctions and
 * symlinks, but never descending into hidden directories), keeps the playable
 * extensions, and inserts every path idempotently. Tags are read once in the
 * page with music-metadata, then saved into {@code local_song} through
 * {@link #saveTags}; a later launch reads the rows instead of reopening every
 * file. Editing a tag in another app shows up after the next read.
 *
 * <p>Files are always referenced in place: the index stores the absolute path
 * and the media server streams it, so nothing is copied into the app's own
 * folder. A webview drop cannot expose the dropped file's path, so the page
 * opens the native file picker and hands the chosen paths to {@link #addFiles}.
 */
public final class LocalMusicService implements AutoCloseable {

    /** Extensions the webview's audio element can usually decode. */
    private static final Set<String> PLAYABLE = Set.of(
            "mp3", "m4a", "m4b", "aac", "flac", "ogg", "oga", "opus",
            "wav", "webm", "wma", "aiff", "aif", "mid", "midi");

    private final LocalSongRepository songs;
    private final long userId;
    private final Set<Path> allowed = ConcurrentHashMap.newKeySet();
    private final LocalMediaServer media;

    public LocalMusicService(Database database) {
        this.songs = new LocalSongRepository(database);
        this.userId = new UserRepository(database).local()
                .getOrElseThrow(error -> new IllegalStateException(FetchError.uiMessage(error)))
                .id();
        this.media = startMediaServer();
        songs.list(userId).forEach(rows -> rows.forEach(row -> allowed.add(fileOf(row.uri()))));
    }

    public String baseUrl() {
        return media == null ? "" : media.baseUrl();
    }

    public boolean isAllowed(Path file) {
        return allowed.contains(file);
    }

    /** Every indexed row, tags included; the page streams each row's {@code uri}. */
    public Either<FetchError, List<LocalSong>> list() {
        return songs.list(userId)
                .peek(rows -> rows.forEach(row -> allowed.add(fileOf(row.uri()))));
    }

    /**
     * Saves the tags the page read, as one transaction. Called once per hydrate
     * pass with every track whose tags were just read.
     */
    public Either<FetchError, Integer> saveTags(java.util.List<LocalSongTags> tags) {
        if (tags == null || tags.isEmpty()) {
            return Either.right(0);
        }
        return songs.saveTags(userId, List.ofAll(tags), Instant.now().getEpochSecond());
    }

    /**
     * Recursively finds playable files under {@code folder} and indexes them.
     * Junctions and directory symlinks are followed, so a music root that links
     * to albums on another drive scans like the real tree.
     */
    public Either<FetchError, ScanSummary> scan(String folder) {
        if (folder == null || folder.isBlank()) {
            return Either.left(new FetchError.BadInput("folder", "Choose a music folder first."));
        }
        Path root;
        try {
            root = Path.of(folder).toAbsolutePath().normalize();
        } catch (RuntimeException badPath) {
            return Either.left(new FetchError.BadInput("folder", "That is not a valid folder path."));
        }
        if (!Files.isDirectory(root)) {
            return Either.left(new FetchError.BadInput("folder", "Not a folder: " + root));
        }

        ArrayList<Path> found = new ArrayList<>();
        try {
            Files.walkFileTree(root, EnumSet.of(FileVisitOption.FOLLOW_LINKS), Integer.MAX_VALUE,
                    new SimpleFileVisitor<>() {
                @Override
                public FileVisitResult preVisitDirectory(Path dir, BasicFileAttributes attrs) {
                    if (!dir.equals(root) && dir.getFileName() != null
                            && dir.getFileName().toString().startsWith(".")) {
                        return FileVisitResult.SKIP_SUBTREE;
                    }
                    return FileVisitResult.CONTINUE;
                }

                @Override
                public FileVisitResult visitFile(Path file, BasicFileAttributes attrs) {
                    if (attrs.isRegularFile() && isPlayable(file)) {
                        found.add(file.toAbsolutePath().normalize());
                    }
                    return FileVisitResult.CONTINUE;
                }

                @Override
                public FileVisitResult visitFileFailed(Path file, IOException error) {
                    // A locked file, a permission-denied subfolder or a symlink
                    // loop must not abort the whole import.
                    return FileVisitResult.CONTINUE;
                }
            });
        } catch (IOException error) {
            return Either.left(new FetchError.Storage("scan " + root, error));
        }

        found.sort(Comparator.comparing(Path::toString, String.CASE_INSENSITIVE_ORDER));
        List<String> uris = List.ofAll(found).map(Path::toString);
        int scanned = uris.size();
        return songs.addAll(userId, uris)
                .map(added -> new ScanSummary(root.toString(), scanned, added))
                .peek(summary -> uris.forEach(uri -> allowed.add(fileOf(uri))));
    }

    /**
     * Indexes files chosen in the native picker, in place. This is the
     * "reference instead of copy" path: the original paths are stored as-is and
     * the media server streams them, so the app keeps no second copy.
     */
    public Either<FetchError, ScanSummary> addFiles(java.util.List<String> paths) {
        if (paths == null || paths.isEmpty()) {
            return Either.left(new FetchError.BadInput("files", "Choose at least one audio file."));
        }
        TreeSet<Path> picked = new TreeSet<>(
                Comparator.comparing(Path::toString, String.CASE_INSENSITIVE_ORDER));
        for (String raw : paths) {
            if (raw == null || raw.isBlank()) continue;
            try {
                Path file = Path.of(raw).toAbsolutePath().normalize();
                if (Files.isRegularFile(file) && isPlayable(file)) {
                    picked.add(file);
                }
            } catch (RuntimeException invalid) {
                // Skip a malformed entry; the rest of the selection still adds.
            }
        }
        if (picked.isEmpty()) {
            return Either.left(new FetchError.BadInput(
                    "files", "The selection had no playable audio files."));
        }
        List<String> uris = List.ofAll(picked).map(Path::toString);
        int scanned = uris.size();
        String folder = picked.first().getParent() == null
                ? "" : picked.first().getParent().toString();
        return songs.addAll(userId, uris)
                .map(added -> new ScanSummary(folder, scanned, added))
                .peek(summary -> uris.forEach(uri -> allowed.add(fileOf(uri))));
    }

    public Either<FetchError, Integer> remove(String uri) {
        return songs.remove(userId, uri).peek(removed -> allowed.remove(fileOf(uri)));
    }

    public Either<FetchError, Integer> clear() {
        return songs.clear(userId).peek(removed -> allowed.clear());
    }

    // ------------------------------------------------------------- helpers

    public static boolean isPlayable(Path file) {
        String name = file.getFileName().toString();
        int dot = name.lastIndexOf('.');
        return dot >= 0 && PLAYABLE.contains(
                name.substring(dot + 1).toLowerCase(Locale.ROOT));
    }

    private static Path fileOf(String uri) {
        try {
            return Path.of(uri).toAbsolutePath().normalize();
        } catch (RuntimeException badPath) {
            return Path.of("");
        }
    }

    private LocalMediaServer startMediaServer() {
        try {
            return LocalMediaServer.start(this::isAllowed);
        } catch (IOException error) {
            // Playback is impossible without the server, but the rest of the
            // page (scanning, tags, library rows) still works.
            return null;
        }
    }

    @Override
    public void close() {
        if (media != null) media.close();
    }

    /** What a completed scan found; {@code added} excludes paths already indexed. */
    public record ScanSummary(String folder, int scanned, int added) {}
}
