package vangogh.create;

import java.util.List;

/**
 * One Generate request. {@code destination} is either an existing project
 * folder ({@code existingProject = true}) or a name for a folder that the
 * first written concept creates.
 */
public record CreateDraft(
        String kind,
        List<ConceptSeed> seeds,
        String angle,
        String language,
        String destination,
        boolean existingProject) {

    public CreateDraft {
        kind = kind == null ? "" : kind.trim();
        seeds = seeds == null ? List.of() : List.copyOf(seeds);
        angle = angle == null ? "" : angle.trim();
        language = ConceptLanguage.fromId(language).id();
        destination = destination == null ? "" : destination.trim();
    }
}
