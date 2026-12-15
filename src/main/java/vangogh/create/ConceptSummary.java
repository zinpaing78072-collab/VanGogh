package vangogh.create;

/** One shelf card: enough to paint the project screen without loading the file. */
public record ConceptSummary(
        String path,
        String kind,
        String title,
        String excerpt,
        int fieldCount,
        String created,
        long modified) {
}
