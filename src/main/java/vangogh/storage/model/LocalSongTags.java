package vangogh.storage.model;

/**
 * The tag values the page read from one indexed file with music-metadata, on
 * their way into {@code local_song}.
 *
 * <p>Every field is already the page's effective value: a file without an album
 * tag arrives as "Unknown album", so the repository never has to tell a missing
 * tag apart from an unread row. {@code uri} must already be indexed for the
 * current user; the update is a no-op otherwise.
 */
public record LocalSongTags(
        String uri,
        String title,
        String artist,
        String album,
        String albumArtist,
        String genre,
        int year,
        int durationMs,
        int trackNo) {}
