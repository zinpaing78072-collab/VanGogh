package vangogh.create;

import java.util.List;

/** One project folder and the concept files it currently holds, newest first. */
public record Project(
        String name,
        long modified,
        List<ConceptSummary> concepts) {

    public Project {
        name = name == null ? "" : name;
        concepts = concepts == null ? List.of() : List.copyOf(concepts);
    }

    public int count() {
        return concepts.size();
    }
}
