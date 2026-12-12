package vangogh.create;

import java.util.List;

/** Projects screen reply: the storage root and every non-empty project folder. */
public record ProjectsReply(String status, String error, String root, List<Project> projects) {

    public static ProjectsReply ok(String root, List<Project> projects) {
        return new ProjectsReply("ok", null, root, projects);
    }

    public static ProjectsReply error(String error) {
        return new ProjectsReply("error", error, "", List.of());
    }
}
