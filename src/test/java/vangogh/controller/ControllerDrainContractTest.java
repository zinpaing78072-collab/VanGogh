package vangogh.controller;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The one-slot drain has one supported parking mechanism: {@link LatestResult}.
 *
 * <p>The pre-fix controllers hand-rolled it as an {@code AtomicReference} plus a
 * generation comparison, and did it in five controllers at once. A stale
 * completion could pass the comparison, lose the CPU to a newer request that
 * cleared the slot, and then park itself anyway, so a poll could be served data
 * that was no longer current ({@code c33619dbc}). {@link LatestResultTest}
 * pins the mechanism's behaviour; this pins the wiring, so a new controller
 * cannot quietly reintroduce the hand-rolled shape.
 *
 * <p>The scan is deliberately a source scan: the wrong shape is a field type,
 * not a call a unit test can observe. A controller that needs a generation
 * counter still uses {@code AtomicInteger}; only the result slot moves.
 */
class ControllerDrainContractTest {

    private static final Path CONTROLLERS = Path.of("src/main/java/vangogh/controller");

    @Test
    void controllersParkDrainResultsThroughLatestResult() {
        List<String> offenders;
        try (Stream<Path> files = Files.list(CONTROLLERS)) {
            offenders = files
                    .filter(path -> path.getFileName().toString().endsWith("Controller.java"))
                    .sorted()
                    .filter(path -> source(path).contains("AtomicReference"))
                    .map(path -> path.getFileName().toString())
                    .toList();
        } catch (IOException error) {
            throw new UncheckedIOException(error);
        }

        assertTrue(offenders.isEmpty(),
                "a controller must park its one-slot drain through LatestResult, not a hand-rolled "
                        + "generation check: " + offenders);
    }

    private static String source(Path path) {
        try {
            return Files.readString(path);
        } catch (IOException error) {
            throw new UncheckedIOException(error);
        }
    }
}
