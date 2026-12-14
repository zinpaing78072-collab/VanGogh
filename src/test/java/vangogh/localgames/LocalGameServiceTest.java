package vangogh.localgames;

import io.vavr.collection.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.storage.Database;
import vangogh.storage.model.LocalGame;
import vangogh.storage.model.LocalGameDraft;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermission;
import java.util.EnumSet;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

/**
 * The local-game seam: a picked folder becomes one linked row, a catalogue
 * game starts unlinked, and a row reports the install state the page dims on.
 */
class LocalGameServiceTest {

    @TempDir
    Path temp;

    private Database database;
    private LocalGameService games;

    private LocalGameService open() {
        database = Database.open(temp.resolve("library.db"));
        games = new LocalGameService(database);
        return games;
    }

    @AfterEach
    void close() {
        if (database != null) database.close();
    }

    @Test
    void aFolderBecomesOneLinkedRowWithItsGameFile() throws Exception {
        Path folder = installFolder("My_Game");
        LocalGameService service = open();

        List<LocalGame.View> rows = service.addFolder(folder.toString()).get();
        assertEquals(1, rows.size());
        LocalGame.View row = rows.get(0);
        assertEquals("My Game", row.title());
        assertEquals(folder.toAbsolutePath().normalize().toString(), row.folder());
        assertNotNull(row.executable(), "the game file is detected");
        assertEquals("ready", row.state());

        assertEquals(1, service.addFolder(folder.toString()).get().size(),
                "adding the same folder twice stays one row");
    }

    @Test
    void aCatalogueGameStartsUnlinkedAndLinksToOneFolder() throws Exception {
        LocalGameService service = open();
        service.add(new LocalGameDraft(
                "thegamesdb:9", "Hollow Knight", 2017, "Metroidvania", "")).get();

        LocalGame.View unlinked = service.list().get().get(0);
        assertEquals("unlinked", unlinked.state());
        assertNull(unlinked.folder());

        Path folder = installFolder("Hollow_Knight");
        service.link("thegamesdb:9", folder.toString()).get();
        LocalGame.View linked = service.list().get().get(0);
        assertEquals("ready", linked.state());
        assertEquals("Hollow Knight", linked.title(), "linking does not overwrite the catalogue title");
    }

    @Test
    void twoRowsCannotClaimTheSameFolder() throws Exception {
        LocalGameService service = open();
        service.add(new LocalGameDraft("thegamesdb:1", "One", 0, "", "")).get();
        service.add(new LocalGameDraft("thegamesdb:2", "Two", 0, "", "")).get();

        Path folder = installFolder("Shared");
        service.link("thegamesdb:1", folder.toString()).get();

        assertTrue(service.link("thegamesdb:2", folder.toString()).isLeft(),
                "the second row is refused");
    }

    @Test
    void removingALinkedRowLeavesTheFolderOnDisk() throws Exception {
        Path folder = installFolder("Keep_Me");
        LocalGameService service = open();
        service.addFolder(folder.toString()).get();

        String key = service.list().get().get(0).key();
        assertTrue(service.remove(key).get().isEmpty());
        assertTrue(Files.isDirectory(folder), "the install folder is untouched");
    }

    @Test
    void theLaunchPickerListsTheFoldersFilesAndMarksTheSelection() throws Exception {
        Path folder = installFolder("Picker");
        writeSecondLaunchable(folder);
        LocalGameService service = open();
        service.addFolder(folder.toString()).get();
        String key = service.list().get().get(0).key();

        var before = service.launchFiles(key).get();
        assertTrue(before.files().size() >= 2, before.files().toString());
        assertEquals(1, before.files().count(LaunchFile::selected));
        assertTrue(before.files().get(0).recommended(), "the best guess leads the list");

        LaunchFile other = before.files().find(file -> !file.selected()).get();
        var after = service.selectExecutable(key, other.path()).get();
        assertTrue(after.files().find(file -> file.path().equals(other.path())).get().selected());
        assertEquals(other.path(), after.games().get(0).executable(),
                "the selected file is the one Play will start");
    }

    @Test
    void aShortcutOutsideTheFolderIsSavedAndSelected() throws Exception {
        Assumptions.assumeTrue(GameInstall.isWindows(),
                "only Windows shortcuts may live outside the install folder");
        Path folder = installFolder("Shortcut_Game");
        LocalGameService service = open();
        service.addFolder(folder.toString()).get();
        String key = service.list().get().get(0).key();

        Path shortcut = temp.resolve("Desktop shortcut.lnk");
        Files.writeString(shortcut, "not a real link");

        var added = service.addLaunchFile(key, shortcut.toString()).get();
        LaunchFile custom = added.files().find(LaunchFile::custom).get();
        assertTrue(custom.selected(), "an added file becomes the selected launch");
        assertEquals(shortcut.toAbsolutePath().normalize().toString(),
                added.games().get(0).executable());
        assertEquals(custom.path(), added.games().get(0).executable());
    }

    @Test
    void aLaunchFileOutsideTheFolderIsRefusedUnlessItIsAShortcut() throws Exception {
        Path folder = installFolder("Guarded");
        LocalGameService service = open();
        service.addFolder(folder.toString()).get();
        String key = service.list().get().get(0).key();

        Path outside = Files.createDirectories(temp.resolve("Elsewhere"))
                .resolve("Outside.exe");
        Files.writeString(outside, "not a game");

        assertTrue(service.addLaunchFile(key, outside.toString()).isLeft(),
                "an arbitrary outside executable is not accepted");
    }

    @Test
    void aDroppedFileNameResolvesInsideTheInstallFolder() throws Exception {
        Path folder = installFolder("Dropped");
        Path inner = Files.createDirectories(folder.resolve("bin"));
        Path hidden = Files.writeString(inner.resolve("Hidden.exe"), "not a game");
        LocalGameService service = open();
        service.addFolder(folder.toString()).get();
        String key = service.list().get().get(0).key();

        var resolved = service.resolveDrop(key, "Hidden.exe").get();

        assertTrue(resolved.isDefined());
        assertEquals(hidden.toAbsolutePath().normalize().toString(), resolved.get());
    }

    @Test
    void playingAnUnlinkedRowReportsWhyInsteadOfLaunching() {        LocalGameService service = open();
        service.add(new LocalGameDraft("thegamesdb:3", "Unlinked", 0, "", "")).get();

        var played = service.play("thegamesdb:3");
        assertTrue(played.isLeft());
        assertTrue(played.getLeft() instanceof vangogh.error.FetchError.BadInput);
    }

    @Test
    void stoppingARowThisAppDidNotLaunchReportsWhy() {
        LocalGameService service = open();
        service.add(new LocalGameDraft("thegamesdb:4", "Idle", 0, "", "")).get();

        var stopped = service.stop("thegamesdb:4");
        assertTrue(stopped.isLeft());
        assertTrue(stopped.getLeft() instanceof vangogh.error.FetchError.BadInput);
        assertEquals("game: That game is not running.",
                vangogh.error.FetchError.uiMessage(stopped.getLeft()));
    }

    /**
     * The reported bug: a game started through a batch stub that calls
     * {@code start} quits the stub at once, and the game it launched lives on.
     * The row must stay "Now playing" until that game exits.
     */
    @Test
    void aBatchStubThatHandsOffKeepsTheRowRunning() throws Exception {
        Assumptions.assumeTrue(GameInstall.isWindows(), "uses a Windows batch stub");
        Path folder = Files.createDirectories(temp.resolve("Stub_Game"));
        Path game = folder.resolve("Game.exe");
        Files.copy(Path.of(System.getenv("SystemRoot"), "System32", "ping.exe"), game);
        Path stub = folder.resolve("Launch Game.bat");
        Files.writeString(stub,
                "@echo off\r\nstart \"\" /b \"%~dp0Game.exe\" -n 10 127.0.0.1\r\n");

        LocalGameService service = open();
        service.addFolder(folder.toString()).get();
        String key = service.list().get().get(0).key();
        service.selectExecutable(key, stub.toString()).get();

        assertTrue(service.play(key).get().get(0).running(), "the press paints Now playing");
        Thread.sleep(2_500);
        assertTrue(service.list().get().get(0).running(),
                "the stub exited, but the game it started is still live");

        service.stop(key).get();
        assertFalse(service.list().get().get(0).running(), "Stop ends the handoff session");
    }

    /**
     * A folder that looks like an install on every platform: a Windows exe and
     * a POSIX executable with the same stem. Detection picks the one this OS
     * can actually launch.
     */
    private Path installFolder(String name) throws IOException {
        Path folder = Files.createDirectories(temp.resolve(name));
        Files.writeString(folder.resolve("Game.exe"), "not a real executable");
        Path posix = folder.resolve("game");
        Files.writeString(posix, "not a real executable");
        if (!System.getProperty("os.name", "").toLowerCase().contains("win")) {
            Set<PosixFilePermission> permissions = EnumSet.of(
                    PosixFilePermission.OWNER_READ,
                    PosixFilePermission.OWNER_WRITE,
                    PosixFilePermission.OWNER_EXECUTE);
            Files.setPosixFilePermissions(posix, permissions);
        }
        return folder;
    }

    /** A second launchable file so the picker has something to switch to. */
    private void writeSecondLaunchable(Path folder) throws IOException {
        Path second = folder.resolve(System.getProperty("os.name", "")
                .toLowerCase().contains("win") ? "Launcher.exe" : "launcher.sh");
        Files.writeString(second, "#!/bin/sh\nexit 0\n");
        if (!System.getProperty("os.name", "").toLowerCase().contains("win")) {
            Files.setPosixFilePermissions(second, EnumSet.of(
                    PosixFilePermission.OWNER_READ,
                    PosixFilePermission.OWNER_WRITE,
                    PosixFilePermission.OWNER_EXECUTE));
        }
    }
}
