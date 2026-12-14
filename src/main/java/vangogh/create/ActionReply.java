package vangogh.create;

/** A delete or reveal reply; {@code path} is the relative file it acted on. */
public record ActionReply(String status, String error, String path) {
}
