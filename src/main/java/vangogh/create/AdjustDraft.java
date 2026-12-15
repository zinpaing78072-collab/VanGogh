package vangogh.create;

/** One Adjust-in-place request: a file path and the editor's note. */
public record AdjustDraft(String path, String note) {

    public AdjustDraft {
        path = path == null ? "" : path.trim();
        note = note == null ? "" : note.trim();
    }
}
