package vangogh.create;

import java.util.List;

/**
 * One whole-artifact save. {@code expectedModified} is the mtime the page
 * loaded; a different one on disk means a hand edit happened meanwhile.
 * {@code force} is the conflict banner's "Overwrite anyway".
 *
 * <p>{@code raw} carries the editable Markdown fallback. When it is non-blank
 * the writer keeps the body verbatim and ignores fields/prose.
 */
public record SaveDraft(
        String path,
        String title,
        List<ConceptField> fields,
        List<String> prose,
        String raw,
        long expectedModified,
        boolean force) {

    public SaveDraft {
        path = path == null ? "" : path.trim();
        title = title == null ? "" : title.trim();
        fields = fields == null ? List.of() : List.copyOf(fields);
        prose = prose == null ? List.of() : List.copyOf(prose);
        raw = raw == null ? "" : raw;
    }
}
