package vangogh.localmovies;

/**
 * One entry in a movie's video picker.
 *
 * <p>{@code path} is the absolute file the page sends back when picked;
 * {@code relative} is its place inside the row's folder, which is what the
 * dropdown prints so two same-named files in different subfolders stay apart.
 * {@code custom} marks the single file of a single-file row, and
 * {@code recommended} flags detection's first choice.
 */
public record LocalMovieFile(
        String path,
        String name,
        String relative,
        boolean custom,
        boolean selected,
        boolean recommended) {}
