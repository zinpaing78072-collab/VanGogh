package vangogh.storage.model;

/**
 * The values the page sends when it adds a catalogue film to My Movies.
 *
 * <p>A draft has no video: the row starts unlinked and the detail page's "Link
 * video" or "Link folder" action fills {@code folder}/{@code file} later. The
 * key is the catalogue identity, already prefixed ({@code tmdb:<id>}), so the
 * same film cannot be added twice.
 */
public record LocalMovieDraft(
        String key,
        String title) {}
