package vangogh.create;

import io.vavr.control.Either;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class CreateStoreTest {

    @TempDir
    Path root;

    private CreateStore store() {
        return new CreateStore(root);
    }

    private static ParsedConcept character(String title) {
        return new ParsedConcept(title,
                List.of(
                        new ConceptField("Role", "Keeper of the ledger."),
                        new ConceptField("Want", "Honest numbers."),
                        new ConceptField("Need", "To admit the lie."),
                        new ConceptField("Wound", "A struck-through name."),
                        new ConceptField("Voice", "Dry and precise.")),
                List.of("Mira checks a river against a book."),
                "", List.of(), "", "");
    }

    private Concept create(String destination, boolean existing, String title) {
        return store().createConcept(ConceptKind.CHARACTER, destination, existing,
                character(title), List.of("Dune"), "Keep it dry", "en").get();
    }

    @Test
    void writesAConceptIntoItsKindFolderAndListsTheProject() throws Exception {
        Concept concept = create("Field Notes", false, "Mira Voss");

        assertEquals("Field Notes/characters/mira-voss.md", concept.path());
        assertTrue(Files.isRegularFile(root.resolve(concept.path())));
        String markdown = Files.readString(root.resolve(concept.path()), StandardCharsets.UTF_8);
        assertTrue(markdown.contains("type: character"));
        assertTrue(markdown.contains("seeds: [Dune]"));
        assertTrue(markdown.contains("- **Role** — Keeper of the ledger."));

        List<Project> projects = store().listProjects().get();
        assertEquals(1, projects.size());
        assertEquals("Field Notes", projects.get(0).name());
        assertEquals(1, projects.get(0).count());
        assertEquals("Mira Voss", projects.get(0).concepts().get(0).title());
    }

    @Test
    void aNameThatAlreadyExistsBecomesASiblingFolder() {
        create("Field Notes", false, "Mira Voss");
        Concept second = create("Field Notes", false, "Someone Else");

        assertEquals("Field Notes (2)/characters/someone-else.md", second.path());
        assertEquals(2, store().listProjects().get().size());
    }

    @Test
    void aDuplicateTitleBecomesASuffixedTitleAndFilename() {
        create("Field Notes", false, "Mira Voss");
        Concept second = create("Field Notes", true, "Mira Voss");

        assertEquals("Mira Voss (2)", second.title());
        assertEquals("Field Notes/characters/mira-voss-2.md", second.path());
    }

    @Test
    void anEmptyProjectFolderIsNotListedAndIsNeverDeleted() throws Exception {
        Concept concept = create("Field Notes", false, "Mira Voss");

        assertTrue(store().deleteConcept(concept.path()).isRight());
        assertTrue(Files.isDirectory(root.resolve("Field Notes/characters")));
        assertTrue(store().listProjects().get().isEmpty());
    }

    @Test
    void saveRefusesToOverwriteAChangedFileUntilForced() throws Exception {
        Concept concept = create("Field Notes", false, "Mira Voss");
        Path file = root.resolve(concept.path());

        // A hand edit after the page loaded is a conflict, not a silent overwrite.
        Files.writeString(file, Files.readString(file) + "\nA hand edit.\n", StandardCharsets.UTF_8);
        Files.setLastModifiedTime(file, java.nio.file.attribute.FileTime.fromMillis(
                concept.modified() + 1_000));
        Either<StoreFailure, Concept> conflict = store().saveConcept(new SaveDraft(
                concept.path(), "Mira Voss", concept.fields(), concept.prose(), "",
                concept.modified(), false));
        assertTrue(conflict.isLeft());
        assertEquals("conflict", conflict.getLeft().status());

        Either<StoreFailure, Concept> forced = store().saveConcept(new SaveDraft(
                concept.path(), "Mira Voss", concept.fields(), concept.prose(), "",
                concept.modified(), true));
        assertTrue(forced.isRight());
        assertFalse(Files.readString(file).contains("A hand edit."));
    }

    @Test
    void savingAnEditedTitleKeepsTheSameFile() {
        Concept concept = create("Field Notes", false, "Mira Voss");
        Concept saved = store().saveConcept(new SaveDraft(
                concept.path(), "Mira Voss, Auditor",
                concept.fields(), concept.prose(), "", concept.modified(), false)).get();

        assertEquals("Mira Voss, Auditor", saved.title());
        assertEquals(concept.path(), saved.path());
    }

    @Test
    void readingAVanishedFileSaysSo() {
        Either<StoreFailure, Concept> read = store().readConcept("Field Notes/characters/gone.md");
        assertTrue(read.isLeft());
        assertEquals("vanished", read.getLeft().status());
    }

    @Test
    void aRawFileOpensAsEditableMarkdown() throws Exception {
        Path folder = root.resolve("Field Notes/characters");
        Files.createDirectories(folder);
        Files.writeString(folder.resolve("loose.md"), """
                # Loose notes

                The city floats on receipts.

                Nobody remembers the first signature.
                """, StandardCharsets.UTF_8);

        Concept concept = store().readConcept("Field Notes/characters/loose.md").get();
        assertTrue(concept.rawMode());
        assertTrue(concept.raw().contains("floats on receipts"));
    }

    @Test
    void slugsAreAsciiLowercaseAndFilesystemSafe() {
        assertEquals("mira-voss-the-water-auditor", ConceptMarkdown.slug("Mira Voss, the Water Auditor"));
        assertEquals("lete", ConceptMarkdown.slug("L'Été"));
        assertEquals("untitled", ConceptMarkdown.slug("!!!"));
    }

    @Test
    void pathsOutsideTheRootAreRejected() {
        assertTrue(store().readConcept("../../etc/passwd").isLeft());
        assertTrue(store().deleteConcept("../outside.md").isLeft());
    }
}
