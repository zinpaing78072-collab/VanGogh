package vangogh.storage.model;

/**
 * One {@code local_movie_episode} row: a single video of a TV-series row.
 *
 * <p>{@code path} is the absolute file, referenced where it lives. {@code
 * ordinal} is the display order after a natural sort of the file names. The
 * watch columns mirror {@link LocalMovie}: position, duration, progress in
 * 0..1 and the epoch second of the last watch (0 = never).
 */
public record LocalMovieEpisode(
        String path,
        String title,
        int ordinal,
        long addedAt,
        long lastWatchedAt,
        int positionSeconds,
        int durationSeconds,
        double progress) {

    /**
     * A view for the page: the row plus what the watch rail paints. {@code
     * selected} marks the episode the player currently opens and {@code state}
     * reads that one file from disk ({@code ready} or {@code missing}).
     */
    public record View(
            String path,
            String title,
            int ordinal,
            long addedAt,
            long lastWatchedAt,
            int positionSeconds,
            int durationSeconds,
            double progress,
            boolean selected,
            String state) {}

    public View view(boolean selected, String state) {
        return new View(path, title, ordinal, addedAt, lastWatchedAt,
                positionSeconds, durationSeconds, progress, selected, state);
    }
}
