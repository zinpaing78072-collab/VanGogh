package vangogh.create;

import io.vavr.control.Either;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ConceptParserTest {

    private static final String FULL = """
            ---
            type: character
            seeds: [Dune, "The 48 Laws of Power"]
            angle: "Keep it dry"
            created: 2026-12-09T14:32:00Z
            ---

            # Mira Voss, the Water Auditor

            - **Role** — Keeper of the city's ration ledger.
            - **Want** — To keep the numbers honest.
            - **Need** — To admit the ledger is a lie.
            - **Wound** — Her mother's name was struck from it.
            - **Voice** — Precise and dry.

            Mira has spent nineteen years checking a river against a book.

            She keeps her mother's page folded inside the cover.
            """;

    @Test
    void parsesFieldsProseAndProvenance() {
        ParsedConcept concept = parse(FULL);

        assertEquals("Mira Voss, the Water Auditor", concept.title());
        assertEquals(5, concept.fields().size());
        assertEquals("Role", concept.fields().get(0).label());
        assertEquals("Keeper of the city's ration ledger.", concept.fields().get(0).value());
        assertEquals(2, concept.prose().size());
        assertEquals(java.util.List.of("Dune", "The 48 Laws of Power"), concept.seeds());
        assertEquals("Keep it dry", concept.angle());
        assertEquals("2026-12-09T14:32:00Z", concept.created());
        assertFalse(concept.rawMode());
    }

    @Test
    void isTolerantAboutLabelFormCaseAndOrder() {
        String text = """
                # A World

                KEY PLACE: A drowned station.
                Tension – The pumps are failing.
                Rule one
                Water is currency.
                **Rule two**: Nobody admits the tide is rising.
                **Rule three** — The archive is underwater.
                """;

        ParsedConcept concept = parse(text, ConceptKind.WORLD);

        assertEquals(5, concept.fields().size());
        assertEquals("Key place", concept.fields().get(0).label());
        assertEquals("Tension", concept.fields().get(1).label());
        assertEquals("Rule one", concept.fields().get(2).label());
        assertEquals("Water is currency.", concept.fields().get(2).value());
        assertEquals("Rule two", concept.fields().get(3).label());
        assertEquals("Nobody admits the tide is rising.", concept.fields().get(3).value());
    }

    @Test
    void ignoresUnknownLabelsAndKeepsTheFieldSetStrict() {
        ParsedConcept concept = parse("""
                # A Character

                - **Role** — Auditor.
                - **Favorite color** — Green.
                - **Want** — Quiet.
                """);

        assertEquals(2, concept.fields().size());
        assertEquals("Role", concept.fields().get(0).label());
        assertEquals("Want", concept.fields().get(1).label());
    }

    @Test
    void fallsBackToRawMarkdownWhenNoLabelIsRecognised() {
        ParsedConcept concept = parse("""
                # Loose notes

                The city floats on a river of receipts.

                Nobody remembers who signed the first one.
                """);

        assertTrue(concept.rawMode());
        assertTrue(concept.raw().contains("river of receipts"));
        assertTrue(concept.fields().isEmpty());
    }

    @Test
    void aPartiallyRecognisedBlockStillParses() {
        ParsedConcept concept = parse("""
                # Half a character

                - **Role** — Auditor.
                - **Need** — To stop.

                A paragraph that survived the hand edit.
                """);

        assertEquals(2, concept.fields().size());
        assertEquals(1, concept.prose().size());
        assertFalse(concept.rawMode());
    }

    @Test
    void rejectsAFileWithNoFieldAndNoBody() {
        Either<vangogh.error.FetchError, ParsedConcept> empty = ConceptParser.parse("", ConceptKind.CHARACTER);
        assertTrue(empty.isLeft());

        Either<vangogh.error.FetchError, ParsedConcept> onlyTitle = ConceptParser.parse(
                "# Nothing here", ConceptKind.CHARACTER);
        assertTrue(onlyTitle.isLeft());
    }

    private static ParsedConcept parse(String text) {
        return parse(text, ConceptKind.CHARACTER);
    }

    private static ParsedConcept parse(String text, ConceptKind kind) {
        return ConceptParser.parse(text, kind).get();
    }
}
