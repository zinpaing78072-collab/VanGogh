package vangogh.create;

import java.util.List;

/**
 * Projects screen reply: the folder concepts live in, the default folder, and
 * every non-empty project underneath the current one.
 *
 * <p>{@code unavailable} means the chosen folder is not there — moved, renamed,
 * or on a drive that is not mounted. It is deliberately not an empty list: an
 * empty folder is a normal starting state, a missing folder is not.
 */
public record ProjectsReply(String status, String error, String root, String defaultRoot,
                            List<Project> projects) {

    public static ProjectsReply ok(String root, String defaultRoot, List<Project> projects) {
        return new ProjectsReply("ok", null, root, defaultRoot, projects);
    }

    public static ProjectsReply unavailable(String root, String defaultRoot) {
        return new ProjectsReply("unavailable", null, root, defaultRoot, List.of());
    }

    public static ProjectsReply error(String error, String root, String defaultRoot) {
        return new ProjectsReply("error", error, root, defaultRoot, List.of());
    }
}
