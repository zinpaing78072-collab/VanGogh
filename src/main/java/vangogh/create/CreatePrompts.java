package vangogh.create;

import java.util.List;

/**
 * The creation prompt contract. One model request per run, plain text out, the
 * template's labels in the reply. Seeds donate tone, mechanisms and tensions;
 * they never donate proper nouns or plot.
 */
public final class CreatePrompts {

    private CreatePrompts() {
    }

    public static String system(ConceptKind kind) {
        StringBuilder out = new StringBuilder();
        out.append("You write original fiction concepts. Reply in plain text, with no preamble ")
                .append("and no commentary outside the concept.\n\n")
                .append("Write one ").append(kind.label().toLowerCase()).append(" concept. ")
                .append("Start with a title line: # <title>\n\n")
                .append("Then write exactly these labelled fields, in this order, one per line, ")
                .append("in the form \"- **Label** — value\":\n");
        for (String field : kind.fields()) {
            out.append("- ").append(field).append('\n');
        }
        out.append("\nThen one blank line and two short paragraphs of prose. ")
                .append("The whole concept is 250-350 words.\n\n")
                .append("Original names, places and plots only. Do not reuse the seeds' proper ")
                .append("nouns, settings or story events; the seeds donate tone, mechanisms and ")
                .append("tensions. Stay inside the template's kind: a character is a person, not ")
                .append("a plot; a world is a place, not a plot summary. The angle, when present, ")
                .append("overrides tone or point of view but never the shape.");
        return out.toString();
    }

    public static String user(CreateDraft draft, ConceptKind kind) {
        StringBuilder out = new StringBuilder();
        out.append("Template: ").append(kind.label()).append("\n");
        out.append("Fields: ").append(String.join(", ", kind.fields())).append("\n\n");

        out.append("Seeds:\n");
        if (draft.seeds().isEmpty()) {
            out.append("- (none)\n");
        } else {
            for (ConceptSeed seed : draft.seeds()) {
                out.append(seedLine(seed)).append('\n');
            }
        }

        out.append('\n');
        if (draft.angle().isBlank()) {
            out.append("Angle: none. Choose a point of view that suits the seeds.\n");
        } else {
            out.append("Angle: ").append(draft.angle()).append('\n');
        }
        out.append("\nWrite the concept now.");
        return out.toString();
    }

    public static String adjustSystem(ConceptKind kind) {
        return system(kind)
                + "\n\nThis is an adjustment, not a new concept: keep the same title and the "
                + "same template shape, and change only what the note asks for. Overwrite the "
                + "whole concept; the result must still be 250-350 words.";
    }

    public static String adjustUser(Concept concept, String note) {
        StringBuilder out = new StringBuilder();
        out.append("Current concept (Markdown):\n\n");
        out.append(ConceptMarkdown.render(
                ConceptKind.fromId(concept.kind()).getOrElse(ConceptKind.CHARACTER),
                concept.title(), concept.fields(), concept.prose(), concept.raw(),
                concept.seeds(), concept.angle(), concept.created()));
        out.append("\nAdjustment note: ").append(note).append('\n');
        out.append("\nRewrite the concept with that adjustment.");
        return out.toString();
    }

    private static String seedLine(ConceptSeed seed) {
        StringBuilder out = new StringBuilder("- \"").append(seed.title()).append('"');
        if (seed.isTyped()) {
            return out.append(" (typed seed)").toString();
        }
        if (seed.isConcept()) {
            out.append(" (concept seed");
            if (!seed.fields().isEmpty()) {
                List<String> fields = seed.fields().stream()
                        .map(field -> field.label() + "=" + field.value())
                        .toList();
                out.append(": ").append(String.join("; ", fields));
            }
            return out.append(')').toString();
        }

        out.append(" (").append(capitalize(seed.form()));
        if (seed.year() > 0) {
            out.append(", ").append(seed.year());
        }
        if (!seed.meta().isBlank()) {
            out.append("; ").append(seed.meta());
        }
        out.append(')');
        if (!seed.overview().isBlank()) {
            out.append(": ").append(seed.overview());
        }
        return out.toString();
    }

    private static String capitalize(String value) {
        if (value == null || value.isBlank()) {
            return "";
        }
        return Character.toUpperCase(value.charAt(0)) + value.substring(1);
    }
}
