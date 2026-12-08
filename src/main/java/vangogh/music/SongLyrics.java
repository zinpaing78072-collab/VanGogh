package vangogh.music;

/**
 * The lyrics lookup's answer for one song.
 *
 * <p>{@link #status()} is one of {@code found}, {@code notfound} or
 * {@code instrumental}. {@link #timed()} says whether the lines carry LRC
 * timestamps (so the panel can hide the time gutter and disable seeking on a
 * plain-text record).
 */
public record SongLyrics(String status, java.util.List<LyricsLine> lines, boolean timed) {

    public static final String FOUND = "found";
    public static final String NOT_FOUND = "notfound";
    public static final String INSTRUMENTAL = "instrumental";

    public static SongLyrics found(java.util.List<LyricsLine> lines, boolean timed) {
        return new SongLyrics(FOUND, lines, timed);
    }

    public static SongLyrics notFound() {
        return new SongLyrics(NOT_FOUND, java.util.List.of(), false);
    }

    public static SongLyrics instrumental() {
        return new SongLyrics(INSTRUMENTAL, java.util.List.of(), false);
    }
}
