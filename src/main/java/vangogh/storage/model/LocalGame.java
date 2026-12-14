package vangogh.storage.model;

/**
 * One {@code local_game} row: a game in My Games, with or without an install.
 *
 * <p>{@code key} is the stable identity the page opens the row by:
 * {@code thegamesdb:<id>} for a catalogue game, {@code folder:<path>} for a
 * folder import. {@code folder} is the absolute install folder and
 * {@code executable} the absolute game file inside it; both stay null until the
 * user links an install. Nothing is copied — the row references the files where
 * they live.
 *
 * <p>{@code addedAt} and {@code lastPlayedAt} are epoch seconds, like every
 * other timestamp in this schema. {@code playtimeSeconds} is accumulated
 * wall-clock time across launches, so it is a duration rather than a timestamp.
 */
public record LocalGame(
        String key,
        String title,
        int year,
        String genre,
        String coverUrl,
        String folder,
        String executable,
        long addedAt,
        long lastPlayedAt,
        long playtimeSeconds) {

    /**
     * A view for the page: the row plus the install state read from disk and
     * whether a launch from this app is still running.
     */
    public record View(
            String key,
            String title,
            int year,
            String genre,
            String coverUrl,
            String folder,
            String executable,
            long addedAt,
            long lastPlayedAt,
            long playtimeSeconds,
            String state,
            boolean running) {}

    public View view(String state, boolean running) {
        return new View(key, title, year, genre, coverUrl, folder, executable,
                addedAt, lastPlayedAt, playtimeSeconds, state, running);
    }
}
