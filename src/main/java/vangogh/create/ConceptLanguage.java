package vangogh.create;

import java.util.Locale;

/**
 * The language a concept's prose is written in.
 *
 * <p>The field labels, the title and the proper nouns stay English whatever
 * this says: the parser matches the labels, {@link ConceptMarkdown#slug} keeps
 * only {@code [a-z0-9]}, and the concept view shows the labels. Only the field
 * values and the prose change language.
 *
 * <p>A file written before this landed carries no {@code lang}, so a missing or
 * unknown value means English.
 */
public enum ConceptLanguage {

    ENGLISH("en", "English"),
    BURMESE("my", "Myanmar");

    private final String id;
    private final String label;

    ConceptLanguage(String id, String label) {
        this.id = id;
        this.label = label;
    }

    public String id() {
        return id;
    }

    public String label() {
        return label;
    }

    public boolean burmese() {
        return this == BURMESE;
    }

    /** The language for a draft or a frontmatter value; unknown means English. */
    public static ConceptLanguage fromId(String value) {
        if (value == null) {
            return ENGLISH;
        }
        String normalized = value.trim().toLowerCase(Locale.ROOT);
        for (ConceptLanguage language : values()) {
            if (language.id.equals(normalized)) {
                return language;
            }
        }
        return ENGLISH;
    }
}
