package vangogh.llm;

/**
 * The four content forms the recommendation prompt knows about. One row per
 * form: the noun the model is asked for, the verb the suggestion takes, and
 * what the pipe-separated disambiguator means to that form's resolver.
 *
 * <p>Music asks for {@code songs}, not albums: the music form resolves against
 * Genius, which searches songs. Changing a noun or a verb invalidates the
 * probe's measured gates (see docs/llm-engine.md).
 */
public enum Form {

    MOVIE("movies", "watch", "release year"),
    MUSIC("songs", "listen to", "artist"),
    BOOK("books", "read", "author"),
    GAME("video games", "play", "release year");

    private final String pluralNoun;
    private final String verb;
    private final String disambiguatorLabel;

    Form(String pluralNoun, String verb, String disambiguatorLabel) {
        this.pluralNoun = pluralNoun;
        this.verb = verb;
        this.disambiguatorLabel = disambiguatorLabel;
    }

    /**
     * Plural noun inserted into the per-form prompt, e.g. "List 10 songs someone
     * who likes … should listen to: …".
     */
    public String pluralNoun() {
        return pluralNoun;
    }

    /** What someone does with the answer: watch, listen to, read, play. */
    public String verb() {
        return verb;
    }

    /** What the second pipe-separated field means for this form. */
    public String disambiguatorLabel() {
        return disambiguatorLabel;
    }
}
