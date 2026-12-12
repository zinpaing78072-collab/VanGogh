package vangogh.localbooks;

import io.vavr.collection.List;
import io.vavr.control.Either;
import io.vavr.control.Option;
import vangogh.error.FetchError;
import vangogh.storage.Database;
import vangogh.storage.LocalBookRepository;
import vangogh.storage.UserRepository;
import vangogh.storage.model.LocalBook;
import vangogh.storage.model.LocalBookDraft;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * My Books: the local PDF index, the folder/file pickers, the loopback reader
 * server, and reading progress.
 *
 * <p>A row is metadata plus a reference to a PDF where it already lives. A
 * folder import records the folder and the best PDF inside it; a single-file
 * import records only that file. A catalogue book starts unlinked so the page
 * can show it under "Needs a file" until the user links one. Nothing is copied.
 *
 * <p>A folder row may hold many PDFs. The detail page lists them and
 * {@link #selectFile(String, String)} moves the one the reader opens onto the
 * row, so a reused folder does not need a second import. The page sends a path
 * only to record it; reading is addressed by the row key.
 *
 * <p>Everything here is synchronous and disk-local, so the controller may call
 * it from the UI thread. Detection is shallow and bounded so a click never
 * walks an entire drive.
 */
public final class LocalBookService implements AutoCloseable {

    private static final int MAX_KEY = 512;
    private static final int MAX_TITLE = 300;
    private static final int MAX_AUTHOR = 300;

    private final LocalBookRepository books;
    private final long userId;
    private final Set<Path> allowed = ConcurrentHashMap.newKeySet();
    private final LocalBookServer server;

    public LocalBookService(Database database) {
        this.books = new LocalBookRepository(database);
        this.userId = new UserRepository(database).local()
                .getOrElseThrow(error -> new IllegalStateException(FetchError.uiMessage(error)))
                .id();
        this.server = startServer();
        books.list(userId).forEach(rows -> rows.forEach(row -> allow(row.file())));
    }

    public String baseUrl() {
        return server == null ? "" : server.baseUrl();
    }

    public boolean isAllowed(Path file) {
        return allowed.contains(file);
    }

    /** Every row, newest first, with its PDF state read from disk. */
    public Either<FetchError, List<LocalBook.View>> list() {
        return books.list(userId)
                .peek(rows -> rows.forEach(row -> allow(row.file())))
                .map(rows -> rows.map(row -> row.view(LocalBookFiles.state(row))));
    }

    /**
     * Adds a catalogue book as an unlinked row. A duplicate key is a no-op, so
     * the detail page's pill can be pressed twice without creating a second row.
     */
    public Either<FetchError, List<LocalBook.View>> add(LocalBookDraft draft) {
        if (draft == null) {
            return Either.left(new FetchError.BadInput("book", "No book to add."));
        }
        String key = clean(draft.key(), MAX_KEY);
        if (key.isEmpty()) {
            return Either.left(new FetchError.BadInput("book", "The book has no catalogue id."));
        }
        String title = clean(draft.title(), MAX_TITLE);
        if (title.isEmpty()) {
            title = "Untitled book";
        }
        LocalBookDraft cleaned = new LocalBookDraft(
                key, title, clean(draft.author(), MAX_AUTHOR), Math.max(0, draft.year()),
                clean(draft.coverUrl(), 2_000));
        return books.add(userId, cleaned, null, null, Instant.now().getEpochSecond())
                .flatMap(added -> list());
    }

    /**
     * Adds one picked PDF as a linked single-file row. The same file added
     * twice stays one row because its key is the path.
     */
    public Either<FetchError, List<LocalBook.View>> addFile(String rawPath) {
        return LocalBookFiles.singleFile(rawPath).flatMap(file -> {
            String path = file.toString();
            String key = "file:" + path;
            Option<LocalBook> claimed = books.byFile(userId, path)
                    .getOrElse(Option.none());
            if (claimed.isDefined()) {
                return claimed.get().key().equals(key)
                        ? list()
                        : Either.<FetchError, List<LocalBook.View>>left(new FetchError.BadInput(
                                "book", "That PDF is already in My Books."));
            }
            LocalBookDraft draft = new LocalBookDraft(
                    key, LocalBookFiles.titleOf(file), "", 0, "");
            return books.add(userId, draft, null, path, Instant.now().getEpochSecond())
                    .peek(added -> allow(path))
                    .flatMap(added -> list());
        });
    }

    /**
     * Adds one folder as a linked book row. The folder name supplies the title
     * and the best PDF inside it is recorded; the same folder added twice stays
     * one row because its key is the path.
     */
    public Either<FetchError, List<LocalBook.View>> addFolder(String rawPath) {
        Path folder = folderOrNull(rawPath);
        if (folder == null) {
            return Either.left(new FetchError.BadInput("folder", "Choose a book folder first."));
        }
        if (!Files.isDirectory(folder)) {
            return Either.left(new FetchError.BadInput("folder", "Not a folder: " + folder));
        }
        String path = folder.toString();
        String key = "folder:" + path;
        String file = LocalBookFiles.detect(folder).getOrElse((String) null);
        LocalBookDraft draft = new LocalBookDraft(
                key, prettyTitle(folder), "", 0, "");
        return books.add(userId, draft, path, file, Instant.now().getEpochSecond())
                .peek(added -> allow(file))
                .flatMap(added -> list());
    }

    /**
     * Links an existing row to a folder or a single PDF. A folder records the
     * folder and its best PDF; a file records only that file, so the picker
     * cannot grow into every PDF beside it.
     */
    public Either<FetchError, List<LocalBook.View>> link(String key, String rawPath) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("book", "No book to link."));
        }
        Path target = pathOrNull(rawPath);
        if (target == null) {
            return Either.left(new FetchError.BadInput("book", "Choose a PDF or folder first."));
        }
        if (Files.isDirectory(target)) {
            String path = target.toString();
            String file = LocalBookFiles.detect(target).getOrElse((String) null);
            Option<LocalBook> claimed = file == null
                    ? Option.none()
                    : books.byFile(userId, file).getOrElse(Option.none());
            if (claimed.isDefined() && !key.equals(claimed.get().key())) {
                return Either.left(new FetchError.BadInput(
                        "book", "That PDF is already in My Books."));
            }
            return books.link(userId, key, path, file)
                    .peek(changed -> allow(file))
                    .flatMap(changed -> changed == 0
                            ? Either.<FetchError, List<LocalBook.View>>left(
                                    new FetchError.BadInput("book", "That book is not in My Books."))
                            : list());
        }
        if (!Files.isRegularFile(target)) {
            return Either.left(new FetchError.BadInput(
                    "book", "That path is gone: " + target));
        }
        return LocalBookFiles.singleFile(target.toString()).flatMap(file -> {
            String path = file.toString();
            Option<LocalBook> claimed = books.byFile(userId, path)
                    .getOrElse(Option.none());
            if (claimed.isDefined() && !key.equals(claimed.get().key())) {
                return Either.<FetchError, List<LocalBook.View>>left(new FetchError.BadInput(
                        "book", "That PDF is already in My Books."));
            }
            return books.link(userId, key, null, path)
                    .peek(changed -> allow(path))
                    .flatMap(changed -> changed == 0
                            ? Either.<FetchError, List<LocalBook.View>>left(
                                    new FetchError.BadInput("book", "That book is not in My Books."))
                            : list());
        });
    }

    /**
     * Every PDF the detail may offer, with the selected one flagged, plus the
     * reloaded library so the page paints the row's recorded file in the same
     * round-trip. A folder row lists the folder's PDFs; a single-file row
     * lists only itself.
     */
    public Either<FetchError, Picker> files(String key) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("book", "No book to inspect."));
        }
        return books.find(userId, key).flatMap(found -> found
                .map(row -> filesFor(row).flatMap(files ->
                        list().map(rows -> new Picker(rows, files))))
                .getOrElse(Either.left(new FetchError.BadInput(
                        "book", "That book is not in My Books."))));
    }

    /** Moves the reader to another PDF from the row's picker. */
    public Either<FetchError, Picker> selectFile(String key, String rawPath) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("book", "No book to change."));
        }
        return books.find(userId, key).flatMap(found -> found
                .map(row -> choose(row, rawPath)
                        .flatMap(file -> books.setFile(userId, key, file.toString())
                                .peek(changed -> allow(file))
                                .flatMap(changed -> changed == 0
                                        ? Either.<FetchError, Picker>left(new FetchError.BadInput(
                                                "book", "That book is not in My Books."))
                                        : files(key))))
                .getOrElse(Either.left(new FetchError.BadInput(
                        "book", "That book is not in My Books."))));
    }

    /** Records the page the reader last showed; progress is derived there. */
    public Either<FetchError, List<LocalBook.View>> saveProgress(
            String key, int page, int pageCount) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("book", "No book to update."));
        }
        return books.saveProgress(userId, key, page, pageCount,
                        Instant.now().getEpochSecond())
                .flatMap(changed -> list());
    }

    /** Drops one row; the PDF on disk is untouched. */
    public Either<FetchError, List<LocalBook.View>> remove(String key) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("book", "No book to remove."));
        }
        return books.remove(userId, key).flatMap(removed -> list());
    }

    // ---------------------------------------------------------------- picker

    private Either<FetchError, List<LocalBookFile>> filesFor(LocalBook row) {
        Path folder = folderOrNull(row.folder());
        Path selected = pathOrNull(row.file());
        ArrayList<String> candidates = new ArrayList<>();
        if (folder != null) {
            candidates.addAll(LocalBookFiles.candidates(folder));
        }
        if (selected != null) {
            candidates.add(selected.toString());
        }
        String recommended = folder != null
                ? LocalBookFiles.detect(folder).getOrElse((String) null)
                : row.file();
        List<String> merged = List.ofAll(LocalBookFiles.merge(candidates));
        return Either.right(merged.map(path -> file(row, folder, path, recommended)));
    }

    private LocalBookFile file(LocalBook row, Path folder, String path, String recommended) {
        Path file = pathOrNull(path);
        String name = file == null ? "" : fileName(file);
        String relative = file == null
                ? name
                : LocalBookFiles.relativeLabel(folder, file);
        boolean selected = path != null && path.equals(row.file());
        boolean isRecommended = path != null && path.equals(recommended);
        allow(path);
        return new LocalBookFile(path, name, relative, folder == null,
                selected, isRecommended);
    }

    /** Accepts a file already saved for the row, or validates a folder file. */
    private Either<FetchError, Path> choose(LocalBook row, String rawPath) {
        Path folder = folderOrNull(row.folder());
        if (folder != null) {
            return LocalBookFiles.validate(folder, rawPath);
        }
        return LocalBookFiles.singleFile(rawPath);
    }

    // ---------------------------------------------------------------- helpers

    private void allow(String raw) {
        allow(pathOrNull(raw));
    }

    private void allow(Path file) {
        if (file != null) {
            allowed.add(file);
        }
    }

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

    private static Path pathOrNull(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return Path.of(raw).toAbsolutePath().normalize();
        } catch (RuntimeException badPath) {
            return null;
        }
    }

    private static String fileName(Path path) {
        return path.getFileName() == null ? "" : path.getFileName().toString();
    }

    private static String prettyTitle(Path folder) {
        String name = fileName(folder);
        String title = name.replace('_', ' ').replaceAll("\\s+", " ").trim();
        return title.isEmpty() ? "Untitled book" : title;
    }

    private static String clean(String value, int max) {
        if (value == null) {
            return "";
        }
        String trimmed = value.strip();
        return trimmed.length() <= max ? trimmed : trimmed.substring(0, max);
    }

    private LocalBookServer startServer() {
        try {
            return LocalBookServer.start(this::isAllowed);
        } catch (IOException error) {
            // Reading is impossible without the server, but the library,
            // linking and progress still work.
            return null;
        }
    }

    @Override
    public void close() {
        if (server != null) server.close();
    }

    /** The PDF picker plus the reloaded library for the same reply. */
    public record Picker(List<LocalBook.View> books, List<LocalBookFile> files) {}
}
