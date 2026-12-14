package vangogh.create;

import io.vavr.control.Either;
import io.vavr.control.Option;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.storage.CreateRootRepository;
import vangogh.storage.Database;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ConceptRootsTest {

    @TempDir
    Path temp;

    private Database database;

    @AfterEach
    void closeDatabase() {
        if (database != null) database.close();
    }

    @Test
    void checkingAFolderDoesNotStoreIt() {
        ConceptRoots roots = ConceptRoots.fixed(temp);

        assertEquals(temp.toAbsolutePath().normalize(), roots.current());
        assertTrue(roots.check(temp).isRight());
        assertEquals(temp.toAbsolutePath().normalize(), roots.current());
    }

    @Test
    void aFolderThatIsNotThereIsRefused() {
        Either<StoreFailure, Path> chosen =
                ConceptRoots.fixed(temp).check(temp.resolve("missing"));

        assertTrue(chosen.isLeft());
        assertEquals("that is not a folder", chosen.getLeft().message());
    }

    @Test
    void aFileIsNotAFolder() throws Exception {
        Path file = Files.writeString(temp.resolve("notes.md"), "text");

        Either<StoreFailure, Path> chosen = ConceptRoots.fixed(temp).check(file);

        assertTrue(chosen.isLeft());
        assertEquals("that is not a folder", chosen.getLeft().message());
    }

    @Test
    void anExistingFolderIsAcceptedAndNormalized() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("Writing"));

        Either<StoreFailure, Path> chosen = ConceptRoots.fixed(temp)
                .check(Path.of(temp.resolve("Writing").toString() + "/./"));

        assertTrue(chosen.isRight());
        assertEquals(folder.toAbsolutePath().normalize(), chosen.get());
    }

    @Test
    void nothingPickedIsRefused() {
        Either<StoreFailure, Path> chosen = ConceptRoots.fixed(temp).check(null);

        assertTrue(chosen.isLeft());
        assertEquals("no folder was picked", chosen.getLeft().message());
    }

    @Test
    void aStoredFolderWinsAndTheDefaultAppliesAgainAfterClearing() throws Exception {
        database = Database.open(temp.resolve("roots.db"));
        CreateRootRepository repository = new CreateRootRepository(database);
        ConceptRoots roots = ConceptRoots.persisted(repository);
        Path folder = Files.createDirectories(temp.resolve("Writing"));

        assertEquals(CreateStore.defaultRoot(), roots.current());

        repository.set(folder).get();
        assertEquals(folder, roots.current());

        repository.clear().get();
        assertEquals(CreateStore.defaultRoot(), roots.current());
    }

    @Test
    void anUnreadableRowFallsBackToTheDefault() {
        // A closed database cannot answer; Create must not go dark over it.
        Database closed = Database.open(temp.resolve("closed.db"));
        CreateRootRepository repository = new CreateRootRepository(closed);
        ConceptRoots roots = ConceptRoots.persisted(repository);
        closed.close();

        assertEquals(CreateStore.defaultRoot(), roots.current());
    }
}
