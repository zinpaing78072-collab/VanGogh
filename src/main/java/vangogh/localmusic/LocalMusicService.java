package vangogh.localmusic;

import io.vavr.collection.List;
import io.vavr.control.Either;
import vangogh.error.FetchError;
import vangogh.storage.Database;
import vangogh.storage.LocalSongRepository;
import vangogh.storage.UserRepository;
import vangogh.storage.model.LocalSong;
import vangogh.storage.model.LocalSongTags;

import java.io.BufferedOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * Local music library: recursive folder scan, the {@code local_song} index, and
 * the loopback media server the page streams from.
 *
 * <p>A scan walks the chosen folder without following hidden directories,
 * keeps the playable extensions, and inserts every path idempotently. Tags are
 * read once in the page with music-metadata, then saved into {@code local_song}
 * through {@link #saveTags}; a later launch reads the rows instead of reopening
 * every file. Editing a tag in another app shows up after the next read.
 *
 * <p>Dropped files have no absolute path in a webview, so the page uploads
 * them in chunks; the service writes them under {@code ~/.van-gogh/music} and
 * indexes the resulting path exactly like a scanned file.
 */
public final class LocalMusicService implements AutoCloseable {

    /** Extensions the webview's audio element can usually decode. */
    private static final Set<String> PLAYABLE = Set.of(
            "mp3", "m4a", "m4b", "aac", "flac", "ogg", "oga", "opus",
            "wav", "webm", "wma", "aiff", "aif", "mid", "midi");

    private static final Path MUSIC_DIR =
            Path.of(System.getProperty("user.home"), ".van-gogh", "music");
    private static final Path IMPORT_DIR = MUSIC_DIR.resolve(".imports");
    private static final int MAX_NAME = 160;
    private static final Pattern UNSAFE = Pattern.compile("[<>:\"|?*\\p{Cntrl}]");

    private final LocalSongRepository songs;
    private final long userId;
    private final Set<Path> allowed = ConcurrentHashMap.newKeySet();
    private final ConcurrentHashMap<String, ImportSession> imports = new ConcurrentHashMap<>();
    private final LocalMediaServer media;

    private static final class ImportSession {
        private final String name;
        private final Path temp;
        private final OutputStream output;

        private ImportSession(String name, Path temp, OutputStream output) {
            this.name = name;
            this.temp = temp;
            this.output = output;
        }
    }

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

    /** Recursively finds playable files under {@code folder} and indexes them. */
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
            Files.walkFileTree(root, new SimpleFileVisitor<>() {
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
                    // A locked file or a permission-denied subfolder must not
                    // abort the whole import.
                    return FileVisitResult.CONTINUE;
                }
            });
        } catch (IOException error) {
            return Either.left(new FetchError.Storage("scan " + root, error));
        }

        found.sort((left, right) -> left.toString().compareToIgnoreCase(right.toString()));
        List<String> uris = List.ofAll(found).map(Path::toString);
        int scanned = uris.size();
        return songs.addAll(userId, uris)
                .map(added -> new ScanSummary(root.toString(), scanned, added))
                .peek(summary -> uris.forEach(uri -> allowed.add(fileOf(uri))));
    }

    public Either<FetchError, Integer> remove(String uri) {
        return songs.remove(userId, uri).peek(removed -> allowed.remove(fileOf(uri)));
    }

    public Either<FetchError, Integer> clear() {
        return songs.clear(userId).peek(removed -> allowed.clear());
    }

    // ------------------------------------------------------- dropped files

    public Either<FetchError, String> beginImport(String name) {
        try {
            Files.createDirectories(IMPORT_DIR);
            String id = UUID.randomUUID().toString();
            Path temp = IMPORT_DIR.resolve(id + ".part");
            OutputStream output = new BufferedOutputStream(Files.newOutputStream(
                    temp, StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING,
                    StandardOpenOption.WRITE), 64 * 1024);
            imports.put(id, new ImportSession(
                    name == null || name.isBlank() ? "track" : name, temp, output));
            return Either.right(id);
        } catch (IOException error) {
            return Either.left(new FetchError.Storage("begin import", error));
        }
    }

    public Either<FetchError, Boolean> appendImport(String id, String data) {
        ImportSession session = imports.get(id);
        if (session == null) {
            return Either.left(new FetchError.BadInput("import", "That import expired."));
        }
        if (data == null || data.isEmpty()) {
            return Either.right(true);
        }
        try {
            byte[] bytes = Base64.getDecoder().decode(data);
            session.output.write(bytes);
            return Either.right(true);
        } catch (IOException | IllegalArgumentException error) {
            cancelImport(id);
            return Either.left(new FetchError.Storage("write import", error));
        }
    }

    public Either<FetchError, String> finishImport(String id) {
        ImportSession session = imports.remove(id);
        if (session == null) {
            return Either.left(new FetchError.BadInput("import", "That import expired."));
        }
        try {
            session.output.close();
            Path target = uniqueTarget(session.name);
            Files.createDirectories(target.getParent());
            Files.move(session.temp, target, java.nio.file.StandardCopyOption.REPLACE_EXISTING);
            String uri = target.toAbsolutePath().normalize().toString();
            return songs.addAll(userId, List.of(uri))
                    .peek(added -> allowed.add(target.toAbsolutePath().normalize()))
                    .map(added -> uri);
        } catch (IOException error) {
            deleteQuietly(session.temp);
            return Either.left(new FetchError.Storage("save import", error));
        }
    }

    public void cancelImport(String id) {
        ImportSession session = imports.remove(id);
        if (session == null) return;
        try {
            session.output.close();
        } catch (IOException ignored) {
            // Best effort: the temp file is deleted below.
        }
        deleteQuietly(session.temp);
    }

    // ------------------------------------------------------------- helpers

    public static boolean isPlayable(Path file) {
        String name = file.getFileName().toString();
        int dot = name.lastIndexOf('.');
        return dot >= 0 && PLAYABLE.contains(
                name.substring(dot + 1).toLowerCase(Locale.ROOT));
    }

    /** The page's relative name becomes a safe path under the app's music folder. */
    private static Path uniqueTarget(String rawName) {
        String cleaned = rawName.replace('\\', '/');
        String[] parts = cleaned.split("/");
        Path relative = MUSIC_DIR;
        for (String part : parts) {
            if (part == null) continue;
            String segment = UNSAFE.matcher(part).replaceAll("_").strip();
            while (segment.endsWith(".") || segment.endsWith(" ")) {
                segment = segment.substring(0, segment.length() - 1);
            }
            if (segment.isEmpty() || ".".equals(segment) || "..".equals(segment)) continue;
            if (segment.length() > MAX_NAME) segment = segment.substring(0, MAX_NAME);
            relative = relative.resolve(segment);
        }
        if (relative.equals(MUSIC_DIR)) relative = MUSIC_DIR.resolve("track");
        Path normalized = relative.toAbsolutePath().normalize();
        if (!normalized.startsWith(MUSIC_DIR.toAbsolutePath().normalize())) {
            normalized = MUSIC_DIR.resolve("track");
        }
        return withSuffix(normalized, 1);
    }

    private static Path withSuffix(Path target, int attempt) {
        if (!Files.exists(target)) return target;
        String name = target.getFileName().toString();
        int dot = name.lastIndexOf('.');
        String stem = dot < 0 ? name : name.substring(0, dot);
        String extension = dot < 0 ? "" : name.substring(dot);
        String next = stem + " (" + attempt + ")" + extension;
        return withSuffix(target.resolveSibling(next), attempt + 1);
    }

    private static Path fileOf(String uri) {
        try {
            return Path.of(uri).toAbsolutePath().normalize();
        } catch (RuntimeException badPath) {
            return Path.of("");
        }
    }

    private static void deleteQuietly(Path file) {
        try {
            Files.deleteIfExists(file);
        } catch (IOException ignored) {
            // Leftover temp files are harmless and cleaned by the next import.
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
