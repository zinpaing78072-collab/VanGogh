package vangogh.create;

/** One labelled block in a concept: a template label and its current value. */
public record ConceptField(String label, String value) {

    public ConceptField {
        label = label == null ? "" : label.trim();
        value = value == null ? "" : value.trim();
    }
}
