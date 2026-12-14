package vangogh.create;

/** Generation drain reply: {@code pending}, {@code done}, {@code error} or {@code superseded}. */
public record CreateReply(int generation, String status, String error, Concept concept) {
}
