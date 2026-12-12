package vangogh.create;

/**
 * A local-file failure with the status the page paints: {@code conflict} (the
 * file changed under the editor), {@code vanished} (it was moved or deleted
 * outside the app), or {@code error} (anything else).
 */
public record StoreFailure(String status, String message) {

    public static StoreFailure conflict() {
        return new StoreFailure("conflict",
                "this file changed on disk; reload it or overwrite it");
    }

    public static StoreFailure vanished() {
        return new StoreFailure("vanished", "this file is no longer here");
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
