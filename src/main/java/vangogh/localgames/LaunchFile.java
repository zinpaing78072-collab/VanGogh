package vangogh.localgames;

/**
 * One launch file the My Games detail can start: a file found inside the
 * install folder or a shortcut/launch file the user added by hand.
 *
 * <p>{@code path} is absolute and is the value the page sends back when the
 * user picks it; {@code relative} is the display label (relative to the
 * install folder, or the parent folder for an added file). {@code custom}
 * marks a file that lives outside the folder, {@code selected} the one Play
 * will start, and {@code recommended} the detection's best guess.
 */
public record LaunchFile(
        String path,
        String name,
        String relative,
        boolean custom,
        boolean selected,
        boolean recommended) {}
