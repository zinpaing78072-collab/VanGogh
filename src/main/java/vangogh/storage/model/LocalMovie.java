package vangogh.storage.model;

/**
 * One {@code local_movie} row: a film in My Movies, with or without a video.
 *
 * <p>{@code key} is the stable identity the page opens the row by:
 * {@code file:<path>} for a single picked video or {@code folder:<path>} for a
 * folder import. {@code folder} is the absolute folder the row reads from and
 * {@code file} the absolute video inside it; both stay null until the user
 * links a file or folder. Nothing is copied — the row references the video
 * where it lives.
 *
 * <p>{@code kind} is the shelf layout: {@code movie} for one video with its
 * picker, {@code series} for a title whose videos are episodes on a watch rail.
 *
 * <p>{@code addedAt} and {@code lastWatchedAt} are epoch seconds, like every
 * other timestamp in this schema. {@code positionSeconds},
 * {@code durationSeconds} and {@code progress} are the position the player last
 * showed; 0 means never watched. A series row mirrors its current episode.
 */
public record LocalMovie(
        String key,
        String title,
        String folder,
        String file,
        String kind,
        long addedAt,
        long lastWatchedAt,
        int positionSeconds,
        int durationSeconds,
        double progress) {

    public static final String MOVIE = "movie";
    public static final String SERIES = "series";

    /**
     * A view for the page: the row plus the video state read from disk.
     * A row has no running session, so there is one flag fewer than My Games.
     */
    public record View(
            String key,
            String title,
            String folder,
            String file,
            String kind,
            long addedAt,
            long lastWatchedAt,
            int positionSeconds,
            int durationSeconds,
            double progress,
            String state) {}

    public View view(String state) {
        return new View(key, title, folder, file, kind, addedAt, lastWatchedAt,
                positionSeconds, durationSeconds, progress, state);
    }
}
