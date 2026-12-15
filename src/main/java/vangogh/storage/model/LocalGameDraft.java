package vangogh.storage.model;

/**
 * The values the page sends when it adds a catalogue game to My Games.
 *
 * <p>A draft has no install: the row starts unlinked and the page's "Link
 * folder" action fills {@code folder}/{@code executable} later. The key is the
 * provider identity, already prefixed ({@code thegamesdb:<id>}), so the same
 * game cannot be added twice.
 */
public record LocalGameDraft(
        String key,
        String title,
        int year,
        String genre,
        String coverUrl) {}
