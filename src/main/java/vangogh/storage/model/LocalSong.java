package vangogh.storage.model;

/**
 * One {@code local_song} row: the absolute file path plus the tags the page
 * read from that file.
 *
 * <p>{@code tagsReadAt} is the epoch second of the last successful tag read, or
 * 0 when the row has never been read (a row created before V3, or a file whose
 * tags failed to parse). A null text field means the file carries no such tag;
 * the page substitutes its filename fallbacks before saving, so a read row
 * normally has every string filled.
 *
 * <p>The row identity is still {@code (user_id, uri)}. These fields are a cache
 * of the file's tags, not a new key: two different files with identical tags
 * stay two rows.
 */
public record LocalSong(
        String uri,
        String title,
        String artist,
        String album,
        String albumArtist,
        String genre,
        int year,
        int durationMs,
        int trackNo,
        String folder,
        long tagsReadAt) {}
