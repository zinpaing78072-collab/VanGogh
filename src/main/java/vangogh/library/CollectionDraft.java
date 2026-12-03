package vangogh.library;

/**
 * What the collection page sends when it saves. {@code id} is blank for a new
 * collection and the stored row id otherwise, so one command creates and edits.
 */
public record CollectionDraft(String id, String name, String accent, String blurb) {

    /** Blank means "create". */
    public java.util.OptionalLong storedId() {
        if (id == null || id.isBlank()) {
            return java.util.OptionalLong.empty();
        }
        try {
            return java.util.OptionalLong.of(Long.parseLong(id.trim()));
        } catch (NumberFormatException malformed) {
            return java.util.OptionalLong.empty();
        }
    }
}
