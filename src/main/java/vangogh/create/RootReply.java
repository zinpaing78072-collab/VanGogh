package vangogh.create;

/**
 * The concept folder after a change: {@code ok} with the folder now in use,
 * {@code invalid} when the picked folder cannot hold concepts, or {@code error}
 * when the choice could not be stored.
 */
public record RootReply(String status, String error, String root, String defaultRoot) {

    public static RootReply ok(String root, String defaultRoot) {
        return new RootReply("ok", null, root, defaultRoot);
    }

    public static RootReply invalid(String error) {
        return new RootReply("invalid", error, "", "");
    }

    public static RootReply error(String error) {
        return new RootReply("error", error, "", "");
    }
}
