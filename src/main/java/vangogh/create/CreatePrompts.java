package vangogh.create;

import java.util.List;
import java.util.Locale;

/**
 * The creation prompt contract. One model request per run, plain text out, the
 * template's labels in the reply. Seeds donate tone, mechanisms and tensions;
 * they never donate proper nouns or plot.
 *
 * <p>A Burmese concept keeps the English labels, the English title and English
 * proper nouns: the parser matches the labels and the filename is a slug of the
 * title. Only the field values and the prose change language, so the Burmese
 * prompt is its own text rather than a translated suffix on the English one.
 */
public final class CreatePrompts {

    private CreatePrompts() {
    }

    /** The original English contract. */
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

    /** The system prompt for one template, in the draft's language. */
    public static String system(ConceptKind kind, String language) {
        return ConceptLanguage.fromId(language).burmese() ? burmeseSystem(kind) : system(kind);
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
        if (ConceptLanguage.fromId(draft.language()).burmese()) {
            out.append("\nWrite the concept now, in Burmese.");
        } else {
            out.append("\nWrite the concept now.");
        }
        return out.toString();
    }

    public static String adjustSystem(ConceptKind kind) {
        return system(kind)
                + "\n\nThis is an adjustment, not a new concept: keep the same title and the "
                + "same template shape, and change only what the note asks for. Overwrite the "
                + "whole concept; the result must still be 250-350 words.";
    }

    /** The adjust contract follows the language the file was written in. */
    public static String adjustSystem(ConceptKind kind, String language) {
        return ConceptLanguage.fromId(language).burmese()
                ? burmeseSystem(kind) + "\n\nThis is an adjustment, not a new concept: keep the "
                + "same title and the same template shape, and change only what the note asks "
                + "for. Overwrite the whole concept. Keep the title and every label in English, "
                + "keep proper nouns in Latin script, and write the result in Burmese at the "
                + "same length."
                : adjustSystem(kind);
    }

    public static String adjustUser(Concept concept, String note) {
        StringBuilder out = new StringBuilder();
        out.append("Current concept (Markdown):\n\n");
        out.append(ConceptMarkdown.render(
                ConceptKind.fromId(concept.kind()).getOrElse(ConceptKind.CHARACTER),
                concept.title(), concept.fields(), concept.prose(), concept.raw(),
                concept.seeds(), concept.angle(), concept.language(), concept.created()));
        out.append("\nAdjustment note: ").append(note).append('\n');
        out.append("\nRewrite the concept with that adjustment.");
        return out.toString();
    }

    /**
     * Burmese concepts: the labels, the title and the proper nouns stay English,
     * everything the reader reads as description is Burmese. The title matters
     * most — {@link ConceptMarkdown#slug} keeps only {@code [a-z0-9]}, so a
     * Burmese title would be saved as {@code untitled.md}.
     */
    private static String burmeseSystem(ConceptKind kind) {
        StringBuilder out = new StringBuilder("""
                You write original fiction concepts. Reply in plain text, with no preamble and no commentary outside the concept.

                Language: write the concept in Burmese, in Myanmar script. The field labels, the Markdown structure and the proper nouns stay in English; every field value and both paragraphs of prose are Burmese.

                Names: the title, and every person, place, faction, rank and invented term, is English in Latin script, spelled the way an English novel would spell it. Never transliterate a name into Burmese script, and never invent a Burmese-sounding name to make the concept feel local. Use a Burmese name only when a seed or the angle clearly sets the story in Myanmar, and then spell it once and keep it consistent.

                Style: modern written Burmese, the register a contemporary Burmese novel uses for narration — not administrative Burmese and not Pali-heavy literary archaism. Do not render an English sentence word for word. Use ordinary Burmese words for ordinary things — water, archive, library, name. Keep an English word inline only for what has no common Burmese word, such as a technical term.

                မြန်မာစာဖြင့် ရေးပါ။ ခေတ်ပြိုင် မြန်မာဝတ္ထုတွေရဲ့ အရေးအသားအတိုင်း သဘာဝကျအောင် ရေးပါ။ လူအမည်၊ နေရာအမည်၊ အဖွဲ့အစည်းအမည်တွေကို အင်္ဂလိပ်စာလုံးနဲ့ ထားပါ။ ဘာသာပြန်ဆန်တဲ့ စာကြောင်းတွေ မရေးပါနဲ့။

                Write one %s concept. Start with a title line: # <title>

                Then write exactly these labelled fields, in this order, one per line, in the form "- **Label** — value". The label is English; the value is Burmese:

                """.formatted(kind.label().toLowerCase(Locale.ROOT)));
        for (String field : kind.fields()) {
            out.append("- ").append(field).append('\n');
        }
        out.append("""

                Then one blank line and two paragraphs of prose, both entirely in Burmese. One English sentence in the prose is a failure. Length: about 1,000–1,400 characters of Burmese, not a literal word count.

                Original names, places and plots only. Do not reuse the seeds' proper nouns, settings or story events; the seeds donate tone, mechanisms and tensions. Stay inside the template's kind: a character is a person, not a plot; a world is a place, not a plot summary. The angle, when present, overrides tone or point of view but never the shape.

                Check before replying: every label is English and spelled exactly as listed; the title and every name are Latin script; both prose paragraphs are Burmese.
                """);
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
