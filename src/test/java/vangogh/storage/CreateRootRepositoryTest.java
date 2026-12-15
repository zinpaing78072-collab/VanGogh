package vangogh.storage;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;

class CreateRootRepositoryTest {

    @TempDir
    Path temp;

    private Database database;
    private CreateRootRepository roots;

    @BeforeEach
    void setUp() {
        database = Database.open(temp.resolve("roots.db"));
        roots = new CreateRootRepository(database);
    }

    @AfterEach
    void tearDown() {
        database.close();
    }

    @Test
    void noRowMeansNoChosenFolder() {
        assertTrue(roots.root().get().isEmpty());
    }

    @Test
    void theChosenFolderSurvivesAReopen() {
        Path folder = temp.resolve("Writing");

        assertEquals(folder, roots.set(folder).get());
        assertEquals(folder, roots.root().get().get());

        database.close();
        database = Database.open(temp.resolve("roots.db"));
        roots = new CreateRootRepository(database);
        assertEquals(folder, roots.root().get().get());
    }

    @Test
    void choosingTheSameFolderTwiceKeepsOneRow() {
        Path folder = temp.resolve("Writing");

        roots.set(folder).get();
        roots.set(folder).get();

        assertEquals(1, database.read(context -> context.fetchCount(
                vangogh.db.Tables.CREATE_ROOT)).intValue());
        assertEquals(folder, roots.root().get().get());
    }

    @Test
    void clearingForgetsTheChoice() {
        roots.set(temp.resolve("Writing")).get();

        assertEquals(1, roots.clear().get().intValue());
        assertTrue(roots.root().get().isEmpty());
    }
}
