package vangogh.localgames;

import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.time.Instant;
import java.time.temporal.ChronoUnit;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The process-matching half of launch tracking: a launcher hands off to the
 * game, so "still running" is decided by the executable's path, not by the
 * handle that was started.
 */
class GameProcessTest {

    @TempDir
    Path temp;

    @Test
    void aProcessFromInsideTheFolderIsTheGame() {
        Path folder = temp.resolve("My Game").toAbsolutePath();
        assertTrue(GameProcess.inside(folder,
                folder.resolve("Game.exe").toString()));
        assertTrue(GameProcess.inside(folder,
                folder.resolve("bin").resolve("Game.exe").toString()));
    }

    @Test
    void aSiblingThatSharesThePrefixIsNotInside() {
        Path folder = temp.resolve("Game").toAbsolutePath();
        assertFalse(GameProcess.inside(folder,
                temp.resolve("GameOther").resolve("Game.exe").toString()),
                "C:\\Games\\Game does not contain C:\\Games\\GameOther");
        assertFalse(GameProcess.inside(folder,
                temp.resolve("Elsewhere").resolve("Game.exe").toString()));
    }

    @Test
    void theLaunchedFileMatchesEvenOutsideTheFolder() {
        Path executable = temp.resolve("Elsewhere").resolve("Game.exe").toAbsolutePath();
        assertTrue(GameProcess.sameFile(executable, executable.toString()));
        assertFalse(GameProcess.sameFile(executable,
                temp.resolve("Elsewhere").resolve("Other.exe").toString()));
    }

    @Test
    void windowsPathsMatchWhateverTheCase() {
        Assumptions.assumeTrue(GameInstall.isWindows(), "case folding is a Windows rule");
        Path executable = temp.resolve("Game.exe").toAbsolutePath();
        assertTrue(GameProcess.sameFile(executable, executable.toString().toUpperCase()));
    }

    @Test
    void aProcessThatStartedLongBeforeThePressIsNotOurs() {
        Instant launchedAt = Instant.now();
        assertTrue(GameProcess.startedNoEarlierThan(null, launchedAt),
                "a hidden start time cannot rule the process out");
        assertTrue(GameProcess.startedNoEarlierThan(launchedAt.minusSeconds(1), launchedAt));
        assertFalse(GameProcess.startedNoEarlierThan(
                launchedAt.minus(1, ChronoUnit.HOURS), launchedAt));
    }
}
