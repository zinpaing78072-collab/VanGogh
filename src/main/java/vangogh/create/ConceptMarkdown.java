package vangogh.create;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;

/**
 * The on-disk shape of a concept. Markdown is the truth: one file per concept,
 * grouped by kind under the project folder, and this writer is the only place
 * that decides how it looks.
 *
 * <p>A Burmese concept records `lang: my` so Adjust rewrites it in Burmese
 * after a reload. English writes no key: it is the default, and files made
 * before the key existed keep their shape.
 */
public final class ConceptMarkdown {

    private ConceptMarkdown() {
    }

    public static String render(ConceptKind kind, String title, List<ConceptField> fields,
                                List<String> prose, String raw, List<String> seeds,
                                String angle, String language, String created) {
        StringBuilder out = new StringBuilder();
        out.append("---\n");
        out.append("type: ").append(kind.id()).append('\n');
        ConceptLanguage spoken = ConceptLanguage.fromId(language);
        if (spoken.burmese()) {
            // English is the default, so an English file keeps its old shape.
            out.append("lang: ").append(spoken.id()).append('\n');
        }
        out.append("seeds: [").append(String.join(", ", seeds.stream().map(ConceptMarkdown::quote).toList()))
                .append("]\n");
        out.append("angle: ").append(quote(angle == null ? "" : angle)).append('\n');
        out.append("created: ").append(created == null ? "" : created).append('\n');
        out.append("---\n\n");

        if (raw != null && !raw.isBlank()) {
            out.append(raw.strip()).append('\n');
            return out.toString();
        }

        String heading = title == null || title.isBlank() ? "Untitled" : title.trim();
        out.append("# ").append(heading).append("\n\n");

        if (fields != null) {
            for (ConceptField field : fields) {
                out.append("- **").append(field.label()).append("** — ")
                        .append(field.value()).append('\n');
            }
            if (!fields.isEmpty()) {
                out.append('\n');
            }
        }

        if (prose != null) {
            for (String paragraph : prose) {
                if (paragraph == null || paragraph.isBlank()) {
                    continue;
                }
                out.append(paragraph.strip()).append("\n\n");
            }
        }

        return out.toString().stripTrailing() + "\n";
    }

    /** A filesystem-safe slug: lowercase, no apostrophes, runs of other text become dashes. */
    public static String slug(String text) {
        String normalized = Normalizer.normalize(text == null ? "" : text, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .toLowerCase(Locale.ROOT)
                .replaceAll("['’]", "")
                .replaceAll("[^a-z0-9]+", "-")
                .replaceAll("^-+|-+$", "");
        return normalized.isBlank() ? "untitled" : normalized;
    }

    /** A frontmatter scalar: quoted only when the plain form would be ambiguous. */
    static String quote(String value) {
        String text = value == null ? "" : value.trim();
        if (text.isEmpty()) {
            return "\"\"";
        }
        if (text.contains(",") || text.contains("[") || text.contains("]")
                || text.contains("\"") || text.contains(":") || text.contains("#")
                || !text.equals(text.strip())) {
            return "\"" + text.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
        }
        return text;
    }
}
