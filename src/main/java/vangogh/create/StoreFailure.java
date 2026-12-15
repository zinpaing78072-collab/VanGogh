package vangogh.create;

/**
 * A local-file failure with the status the page paints: {@code conflict} (the
 * file changed under the editor), {@code vanished} (it was moved or deleted
 * outside the app), {@code unavailable} (the concept folder is not there), or
 * {@code error} (anything else).
 */
public record StoreFailure(String status, String message) {

    public static StoreFailure conflict() {
        return new StoreFailure("conflict",
                "this file changed on disk; reload it or overwrite it");
    }

    public static StoreFailure vanished() {
        return new StoreFailure("vanished", "this file is no longer here");
    }

    /**
     * The concept folder is not there: moved, renamed, or on a drive that is not
     * mounted. Distinct from an empty folder, which is a normal starting state.
     */
    public static StoreFailure unavailable() {
        return new StoreFailure("unavailable", "your concept folder is not available");
    }

    public static StoreFailure error(Throwable cause) {
        String message = cause == null || cause.getMessage() == null
                ? "the file operation failed"
                : cause.getMessage();
        return new StoreFailure("error", message);
    }

    public static StoreFailure badInput(String message) {
        return new StoreFailure("error", message);
    }
}
