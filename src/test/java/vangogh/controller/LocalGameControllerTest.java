package vangogh.controller;

import build.krema.core.CommandRegistry;
import build.krema.core.ipc.IpcHandler;
import build.krema.core.util.Json;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.localgames.LocalGameService;
import vangogh.storage.Database;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermission;
import java.util.EnumSet;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

/**
 * My Games' IPC seam.
 *
 * <p>The pill's draft is sent as one JSON object, so the test drives the real
 * {@link CommandRegistry}: a record Jackson cannot construct would arrive as
 * null and the add would silently fail. Folder linking is exercised against a
 * real temp directory, and nothing is launched — the play command is only
 * asked about a row that has no install.
 */
class LocalGameControllerTest {

    @TempDir
    Path temp;

    private Database database;

    private LocalGameController controller() {
        database = Database.open(temp.resolve("games.db"));
        return new LocalGameController(new LocalGameService(database));
    }

    private CommandRegistry registry(LocalGameController controller) {
        CommandRegistry registry = new CommandRegistry();
        registry.register(controller);
        return registry;
    }

    @AfterEach
    void close() {
        if (database != null) database.close();
    }

    @Test
    void loadOnAnEmptyIndexAnswersOkWithNoGames() {
        LocalGameController.LocalGamesReply reply = controller().loadLocalGames();

        assertEquals("ok", reply.status());
        assertNull(reply.error());
        assertEquals(java.util.List.of(), reply.games());
    }

    /**
     * Exactly what the detail page's pill sends after a game's detail loads.
     * The row starts unlinked, and pressing the pill twice stays one row.
     */
    @Test
    void thePagesPillPayloadBindsAndStartsUnlinked() throws Exception {
        CommandRegistry registry = registry(controller());
        String draft = """
                {"key":"thegamesdb:1024","title":"Hollow Knight","year":2017,
                 "genre":"Metroidvania \\u00b7 Platformer",
                 "coverUrl":"https://images.example/hollow.jpg"}
                """;
        IpcHandler.IpcRequest add = new IpcHandler.IpcRequest(
                "addLocalGame", Json.mapper().readTree(draft));

        Object first = registry.invoke(add);
        assertInstanceOf(LocalGameController.LocalGamesReply.class, first);
        var added = (LocalGameController.LocalGamesReply) first;
        assertEquals("ok", added.status());
        assertEquals(1, added.games().size());
        assertEquals("thegamesdb:1024", added.games().get(0).key());
        assertEquals("Hollow Knight", added.games().get(0).title());
        assertEquals("unlinked", added.games().get(0).state());

        registry.invoke(add);
        var twice = (LocalGameController.LocalGamesReply) registry.invoke(
                new IpcHandler.IpcRequest("loadLocalGames", null));
        assertEquals(1, twice.games().size(), "the same key stays one row");
    }

    @Test
    void linkingAFolderThroughTheCommandDetectsTheGameFile() throws Exception {
        CommandRegistry registry = registry(controller());
        registry.invoke(new IpcHandler.IpcRequest("addLocalGame",
                Json.mapper().readTree("""
                        {"key":"thegamesdb:7","title":"Celeste","year":2018,
                         "genre":"","coverUrl":""}
                        """)));

        String folder = installFolder("Celeste").toString();
        String args = Json.mapper().writeValueAsString(
                java.util.Map.of("key", "thegamesdb:7", "path", folder));
        var linked = (LocalGameController.LocalGamesReply) registry.invoke(
                new IpcHandler.IpcRequest("linkLocalGameFolder",
                        Json.mapper().readTree(args)));

        assertEquals("ok", linked.status());
        var row = linked.games().get(0);
        assertEquals("ready", row.state());
        assertEquals(folder, row.folder());
        assertNotNull(row.executable(), "the folder's game file is recorded");
        assertEquals("Celeste", row.title(), "linking keeps the catalogue title");
    }

    @Test
    void aFolderImportAndRemovalLeaveTheFolderOnDisk() throws Exception {
        CommandRegistry registry = registry(controller());
        Path folder = installFolder("Night_Circuit");

        var added = (LocalGameController.LocalGamesReply) registry.invoke(
                new IpcHandler.IpcRequest("addLocalGameFolder",
                        Json.mapper().readTree(Json.mapper().writeValueAsString(
                                java.util.Map.of("path", folder.toString())))));
        assertEquals(1, added.games().size());
        assertEquals("Night Circuit", added.games().get(0).title());
        assertEquals("ready", added.games().get(0).state());

        String key = added.games().get(0).key();
        var removed = (LocalGameController.LocalGamesReply) registry.invoke(
                new IpcHandler.IpcRequest("removeLocalGame",
                        Json.mapper().readTree(Json.mapper().writeValueAsString(
                                java.util.Map.of("key", key)))));
        assertEquals(java.util.List.of(), removed.games());
        assertTrue(Files.isDirectory(folder), "removing a row never touches the install");
    }

    @Test
    void playingAnUnlinkedRowAnswersWithTheReason() {
        LocalGameController controller = controller();
        controller.addLocalGame(new vangogh.storage.model.LocalGameDraft(
                "thegamesdb:3", "Unlinked", 0, "", ""));

        LocalGameController.LocalGamesReply reply = controller.playLocalGame("thegamesdb:3");

        assertEquals("error", reply.status());
        assertEquals("game: Link a game folder first.", reply.error());
    }

    @Test
    void stoppingARowWithNoLiveLaunchAnswersWithTheReason() {
        LocalGameController controller = controller();
        controller.addLocalGame(new vangogh.storage.model.LocalGameDraft(
                "thegamesdb:5", "Idle", 0, "", ""));

        LocalGameController.LocalGamesReply reply = controller.stopLocalGame("thegamesdb:5");

        assertEquals("error", reply.status());
        assertEquals("game: That game is not running.", reply.error());
    }

    @Test
    void theLaunchCommandsListAndSwitchTheRecordedFile() throws Exception {
        CommandRegistry registry = registry(controller());
        Path folder = installFolder("Picker");
        writeSecondLaunchable(folder);

        var added = (LocalGameController.LocalGamesReply) registry.invoke(
                new IpcHandler.IpcRequest("addLocalGameFolder",
                        Json.mapper().readTree(Json.mapper().writeValueAsString(
                                java.util.Map.of("path", folder.toString())))));
        String key = added.games().get(0).key();

        var loaded = (LocalGameController.LocalGameLaunchReply) registry.invoke(
                new IpcHandler.IpcRequest("loadLocalGameLaunchFiles",
                        Json.mapper().readTree(Json.mapper().writeValueAsString(
                                java.util.Map.of("key", key)))));
        assertEquals("ok", loaded.status());
        assertEquals(key, loaded.key());
        assertFalse(loaded.files().isEmpty(), "the folder's files are offered");
        assertEquals(1, loaded.games().size());

        String other = loaded.files().stream()
                .filter(file -> !file.selected())
                .findFirst()
                .orElseThrow()
                .path();
        var selected = (LocalGameController.LocalGameLaunchReply) registry.invoke(
                new IpcHandler.IpcRequest("selectLocalGameExecutable",
                        Json.mapper().readTree(Json.mapper().writeValueAsString(
                                java.util.Map.of("key", key, "path", other)))));
        assertEquals("ok", selected.status());
        assertEquals(other, selected.games().get(0).executable());

        var resolved = (LocalGameController.LocalGameDropReply) registry.invoke(
                new IpcHandler.IpcRequest("resolveLocalGameDrop",
                        Json.mapper().readTree(Json.mapper().writeValueAsString(
                                java.util.Map.of("key", key,
                                        "name", Path.of(other).getFileName().toString())))));
        assertEquals("ok", resolved.status());
        assertEquals(other, resolved.path(), "a bare dropped name resolves in the folder");
    }

    /** A folder that looks like an install on every platform, as in the service test. */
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
        boolean windows = System.getProperty("os.name", "").toLowerCase().contains("win");
        Path second = folder.resolve(windows ? "Launcher.exe" : "launcher.sh");
        Files.writeString(second, "#!/bin/sh\nexit 0\n");
        if (!windows) {
            Files.setPosixFilePermissions(second, EnumSet.of(
                    PosixFilePermission.OWNER_READ,
                    PosixFilePermission.OWNER_WRITE,
                    PosixFilePermission.OWNER_EXECUTE));
        }
    }
}
