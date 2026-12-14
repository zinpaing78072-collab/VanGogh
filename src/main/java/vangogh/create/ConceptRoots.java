package vangogh.create;

import io.vavr.control.Either;
import vangogh.storage.CreateRootRepository;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.function.Supplier;

/**
 * Which folder holds the projects: the one the user picked, or the default.
 *
 * <p>The folder is read per call, never captured at launch: it can change while
 * the app runs, and every command must act on the folder the page is showing.
 * A stored folder that is gone stays stored, so the page can say which folder
 * went missing instead of silently listing a different library.
 */
public final class ConceptRoots {

    private final Supplier<Path> current;

    private ConceptRoots(Supplier<Path> current) {
        this.current = current;
    }

    /**
     * Production: the {@code create_root} row, defaulting to the VanGogh folder
     * under Documents when no folder was chosen or the row cannot be read.
     */
    public static ConceptRoots persisted(CreateRootRepository repository) {
        return new ConceptRoots(() -> repository.root()
                .toOption()
                .flatMap(chosen -> chosen)
                .getOrElse(CreateStore::defaultRoot));
    }

    /** Test seam: one fixed folder and no database. */
    public static ConceptRoots fixed(Path root) {
        Path fixed = root.toAbsolutePath().normalize();
        return new ConceptRoots(() -> fixed);
    }

    public Path current() {
        return current.get().toAbsolutePath().normalize();
    }

    /**
     * Checks a picked folder. It has to exist and be writable: concepts are
     * written here, and a read-only pick would only fail at the first Save.
     * The app never creates the folder; a pick is a choice, not a mkdir.
     */
    public Either<StoreFailure, Path> check(Path candidate) {
        if (candidate == null) {
            return Either.left(StoreFailure.badInput("no folder was picked"));
        }
        Path folder = candidate.toAbsolutePath().normalize();
        if (!Files.isDirectory(folder)) {
            return Either.left(StoreFailure.badInput("that is not a folder"));
        }
        if (!writable(folder)) {
            return Either.left(StoreFailure.badInput("that folder cannot be written to"));
        }
        return Either.right(folder);
    }

    /** A real write, deleted at once: on a network share isWritable lies. */
    private static boolean writable(Path folder) {
        try {
            Files.deleteIfExists(Files.createTempFile(folder, ".vangogh-", ".tmp"));
            return true;
        } catch (IOException | SecurityException error) {
            return false;
        }
    }
}
