package vangogh.controller;

import build.krema.core.KremaCommand;
import io.vavr.collection.List;
import vangogh.error.FetchError;
import vangogh.localbooks.LocalBookFile;
import vangogh.localbooks.LocalBookService;
import vangogh.storage.model.LocalBook;
import vangogh.storage.model.LocalBookDraft;

/**
 * My Books' IPC surface.
 *
 * <p>Every command is a synchronous SQLite or bounded-disk call on the UI
 * thread, so there is no generation or drain: a write returns the reloaded
 * library in one reply. The reply also carries the loopback server's base URL,
 * because the page needs it to hand a PDF to the reader.
 *
 * <p>The page sends a folder or file path only to record it. Reading is
 * addressed by row key: {@code loadLocalBookFiles} lists the PDFs and
 * {@code selectLocalBookFile} writes the reader's choice onto the row.
 */
public class LocalBookController {

    private final LocalBookService local;

    public LocalBookController(LocalBookService local) {
        this.local = local;
    }

    /** Every row, newest first, with its PDF state and the reader's base URL. */
    @KremaCommand
    public LocalBooksReply loadLocalBooks() {
        return local.list().fold(this::fromError, this::ok);
    }

    /** Adds a catalogue book as an unlinked row (the detail page's pill). */
    @KremaCommand
    public LocalBooksReply addLocalBook(LocalBookDraft draft) {
        return local.add(draft).fold(this::fromError, this::ok);
    }

    /** Adds one picked PDF as a single-file row. */
    @KremaCommand
    public LocalBooksReply addLocalBookFile(String path) {
        return local.addFile(path).fold(this::fromError, this::ok);
    }

    /** Adds one picked folder; its best PDF becomes the selected file. */
    @KremaCommand
    public LocalBooksReply addLocalBookFolder(String path) {
        return local.addFolder(path).fold(this::fromError, this::ok);
    }

    /** Links (or re-links) an existing row to a folder or a single PDF. */
    @KremaCommand
    public LocalBooksReply linkLocalBook(String key, String path) {
        return local.link(key, path).fold(this::fromError, this::ok);
    }

    @KremaCommand
    public LocalBooksReply removeLocalBook(String key) {
        return local.remove(key).fold(this::fromError, this::ok);
    }

    /** Every PDF the detail can offer, plus the reloaded library. */
    @KremaCommand
    public LocalBookFilesReply loadLocalBookFiles(String key) {
        return local.files(key).fold(
                error -> filesError(key, error),
                files -> filesOk(key, files));
    }

    /** Switches the reader to another PDF from the picker. */
    @KremaCommand
    public LocalBookFilesReply selectLocalBookFile(String key, String path) {
        return local.selectFile(key, path).fold(
                error -> filesError(key, error),
                files -> filesOk(key, files));
    }

    /** Records the page the reader last showed. */
    @KremaCommand
    public LocalBooksReply saveLocalBookProgress(String key, int page, int pageCount) {
        return local.saveProgress(key, page, pageCount).fold(this::fromError, this::ok);
    }

    private LocalBooksReply ok(List<LocalBook.View> books) {
        return new LocalBooksReply("ok", null, local.baseUrl(), books.toJavaList());
    }

    private LocalBooksReply fromError(FetchError error) {
        return new LocalBooksReply(
                "error", FetchError.uiMessage(error), local.baseUrl(), java.util.List.of());
    }

    private LocalBookFilesReply filesOk(String key, LocalBookService.Picker files) {
        return new LocalBookFilesReply("ok", null, key,
                files.files().toJavaList(), files.books().toJavaList());
    }

    private LocalBookFilesReply filesError(String key, FetchError error) {
        return new LocalBookFilesReply("error", FetchError.uiMessage(error), key,
                java.util.List.of(), java.util.List.of());
    }

    public record LocalBooksReply(
            String status, String error, String baseUrl,
            java.util.List<LocalBook.View> books) {}

    public record LocalBookFilesReply(
            String status, String error, String key,
            java.util.List<LocalBookFile> files,
            java.util.List<LocalBook.View> books) {}
}
