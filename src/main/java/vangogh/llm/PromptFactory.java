package vangogh.llm;

/**
 * The fixed prompt contract the probe measured. Kept in one place on purpose:
 * parser and resolvers were tuned against exactly this text, so rewording it
 * invalidates the measured resolution rates.
 *
 * <p>Format rules live in the system message; the query always travels in the
 * user message, verbatim, whatever shape it has (a title, a vibe, broken
 * grammar). No JSON mode, no few-shot examples.
 *
 * <p>The user message asks for the form's own medium ("movies someone who likes
 * X should watch") rather than "titles related to X", so a title search and a
 * Home seed line read the same way to the model: something in the spirit of the
 * query, not the query itself.
 */
public final class PromptFactory {

    public static final String SYSTEM = "You recommend entertainment titles. "
            + "Reply with one item per line, two fields separated by a pipe character: "
            + "title | disambiguator. "
            + "No numbering, no quotes, no explanations, no commentary.";

    private PromptFactory() {
    }

    public static String user(Form form, String query, int titles) {
        return "List " + titles + " " + form.pluralNoun() + " someone who likes " + query
                + " should " + form.verb() + ":"
                + "\nFormat each line as: title | " + form.disambiguatorLabel();
    }
}
