package vangogh.create;

import java.util.List;

/** The parser's outcome: frontmatter provenance plus the editable document. */
public record ParsedConcept(
        String title,
        List<ConceptField> fields,
        List<String> prose,
        String raw,
        List<String> seeds,
        String angle,
        String created) {

    public ParsedConcept {
        title = title == null ? "" : title.trim();
        fields = fields == null ? List.of() : List.copyOf(fields);
        prose = prose == null ? List.of() : List.copyOf(prose);
        raw = raw == null ? "" : raw;
        seeds = seeds == null ? List.of() : List.copyOf(seeds);
        angle = angle == null ? "" : angle;
        created = created == null ? "" : created;
    }

    public boolean rawMode() {
        return !raw.isBlank();
    }
}
