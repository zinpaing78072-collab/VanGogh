package vangogh.storage.model;

/**
 * One {@code local_book} row: a book in My Books, with or without a PDF.
 *
 * <p>{@code key} is the stable identity the page opens the row by:
 * {@code openlibrary:<workKey>} for a catalogue book, {@code file:<path>} for a
 * single picked PDF, or {@code folder:<path>} for a folder import.
 * {@code folder} is the absolute folder the row reads from and {@code file} the
 * absolute PDF inside it; both stay null until the user links a file or folder.
 * Nothing is copied — the row references the PDF where it lives.
 *
 * <p>{@code addedAt} and {@code lastReadAt} are epoch seconds, like every other
 * timestamp in this schema. {@code lastPage}, {@code pageCount} and
 * {@code progress} are the page the reader last showed; 0 means never read.
 */
public record LocalBook(
        String key,
        String title,
        String author,
        int year,
        String coverUrl,
        String folder,
        String file,
        long addedAt,
        long lastReadAt,
        int lastPage,
        int pageCount,
        double progress) {

    /**
     * A view for the page: the row plus the file state read from disk.
     * A row has no running session, so there is one flag fewer than My Games.
     */
    public record View(
            String key,
            String title,
            String author,
            int year,
            String coverUrl,
            String folder,
            String file,
            long addedAt,
            long lastReadAt,
            int lastPage,
            int pageCount,
            double progress,
            String state) {}

    public View view(String state) {
        return new View(key, title, author, year, coverUrl, folder, file,
                addedAt, lastReadAt, lastPage, pageCount, progress, state);
    }
}
