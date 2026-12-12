package vangogh.create;

/** A read or save reply: {@code ok}, {@code conflict}, {@code vanished} or {@code error}. */
public record ConceptReply(String status, String error, Concept concept) {
}
