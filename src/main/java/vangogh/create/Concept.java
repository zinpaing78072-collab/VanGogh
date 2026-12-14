package vangogh.create;

import java.util.List;

/**
 * One concept as the page sees it: identity, parsed fields and prose, plus the
 * provenance the file's frontmatter carries.
 *
 * <p>{@code path} is relative to the VanGogh root and always uses forward
 * slashes ("Field Notes/characters/mira-voss.md"). {@code raw} is set only
 * when no template label was recognised and the body is non-empty: the page
 * then edits the whole body as Markdown.
 */
public record Concept(
        String path,
        String project,
        String kind,
        String title,
        List<ConceptField> fields,
        List<String> prose,
        String raw,
        List<String> seeds,
        String angle,
        String created,
        String language,
        long modified) {

    public Concept {
        path = path == null ? "" : path;
        project = project == null ? "" : project;
        kind = kind == null ? "" : kind;
        title = title == null ? "" : title;
        fields = fields == null ? List.of() : List.copyOf(fields);
        prose = prose == null ? List.of() : List.copyOf(prose);
        raw = raw == null ? "" : raw;
        seeds = seeds == null ? List.of() : List.copyOf(seeds);
        angle = angle == null ? "" : angle;
        created = created == null ? "" : created;
        language = ConceptLanguage.fromId(language).id();
    }

    public boolean rawMode() {
        return !raw.isBlank();
    }

    /** The one-line shelf excerpt: the first sentence of the prose. */
    public String excerpt() {
        if (!prose.isEmpty()) {
            String first = prose.get(0).trim();
            int stop = first.indexOf(". ");
            if (stop > 40) {
                return first.substring(0, stop + 1);
            }
            return first;
        }
        if (!raw.isBlank()) {
            String body = raw.replaceFirst("(?s)^#.*?\n", "").trim();
            return body.length() > 180 ? body.substring(0, 180) + "…" : body;
        }
        return "";
    }
}
