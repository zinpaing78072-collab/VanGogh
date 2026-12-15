package vangogh.create;

import java.util.List;

/**
 * One piece of provenance handed to the model: a saved catalogue work, a
 * typed line, or a finished concept. The app already stores the catalogue
 * fields, so no seed costs a network round trip.
 *
 * <p>{@code form} is one of {@code movie}, {@code music}, {@code book},
 * {@code game}, {@code concept} or {@code typed}. Only a concept seed carries
 * {@code fields}.
 */
public record ConceptSeed(
        String title,
        String form,
        int year,
        String meta,
        String overview,
        List<ConceptField> fields) {

    public ConceptSeed {
        title = title == null ? "" : title.trim();
        form = form == null || form.isBlank() ? "typed" : form.trim().toLowerCase(java.util.Locale.ROOT);
        meta = meta == null ? "" : meta.trim();
        overview = overview == null ? "" : overview.trim();
        fields = fields == null ? List.of() : List.copyOf(fields);
    }

    /** A typed seed carries nothing but its text. */
    public static ConceptSeed typed(String text) {
        return new ConceptSeed(text, "typed", 0, "", "", List.of());
    }

    public boolean isTyped() {
        return "typed".equals(form);
    }

    public boolean isConcept() {
        return "concept".equals(form);
    }

    /** The provenance line written into the concept's frontmatter. */
    public String provenance() {
        return title;
    }
}
