package vangogh.storage.model;

/**
 * The values the page sends when it adds a catalogue book to My Books.
 *
 * <p>A draft has no PDF: the row starts unlinked and the detail page's "Link
 * file" or "Link folder" action fills {@code folder}/{@code file} later. The
 * key is the catalogue identity, already prefixed ({@code openlibrary:<workKey>}),
 * so the same book cannot be added twice.
 */
public record LocalBookDraft(
        String key,
        String title,
        String author,
        int year,
        String coverUrl) {}
