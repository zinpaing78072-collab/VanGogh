package vangogh.controller;

import build.krema.core.KremaCommand;
import io.vavr.collection.List;
import vangogh.error.FetchError;
import vangogh.localgames.LaunchFile;
import vangogh.localgames.LocalGameService;
import vangogh.storage.model.LocalGame;
import vangogh.storage.model.LocalGameDraft;

/**
 * My Games' IPC surface.
 *
 * <p>Every command is a synchronous SQLite or shallow-disk call on the UI
 * thread, so there is no generation or drain: a write returns the reloaded
 * library in one reply. Only the chosen folder is read, and detection is
 * bounded, so a click cannot stall the window on a deep tree.
 *
 * <p>The page sends a folder path to link but never a path to run:
 * {@code playLocalGame} addresses the row by key and the service launches the
 * executable already recorded in the database. The launch-file commands accept
 * a path only to record it; Play still reads the stored selection.
 */
public class LocalGameController {

    private final LocalGameService local;

    public LocalGameController(LocalGameService local) {
        this.local = local;
    }

    /** Every row, newest first, with its install state. */
    @KremaCommand
    public LocalGamesReply loadLocalGames() {
        return local.list().fold(LocalGameController::fromError, LocalGameController::ok);
    }

    /** Adds a catalogue game as an unlinked row (the detail page's pill). */
    @KremaCommand
    public LocalGamesReply addLocalGame(LocalGameDraft draft) {
        return local.add(draft).fold(LocalGameController::fromError, LocalGameController::ok);
    }

    /** Adds one picked install folder as a linked game. */
    @KremaCommand
    public LocalGamesReply addLocalGameFolder(String path) {
        return local.addFolder(path).fold(LocalGameController::fromError, LocalGameController::ok);
    }

    /** Links (or re-links) an existing row to an install folder. */
    @KremaCommand
    public LocalGamesReply linkLocalGameFolder(String key, String path) {
        return local.link(key, path).fold(LocalGameController::fromError, LocalGameController::ok);
    }

    @KremaCommand
    public LocalGamesReply removeLocalGame(String key) {
        return local.remove(key).fold(LocalGameController::fromError, LocalGameController::ok);
    }

    /**
     * Every launch file the detail can offer, plus the reloaded library. The
     * detected files come from the install folder; added shortcuts are kept in
     * {@code local_game_launch}.
     */
    @KremaCommand
    public LocalGameLaunchReply loadLocalGameLaunchFiles(String key) {
        return local.launchFiles(key)
                .fold(error -> launchError(key, error), launches -> launchOk(key, launches));
    }

    /** Records one launch file and makes it the selected one. */
    @KremaCommand
    public LocalGameLaunchReply addLocalGameLaunchFile(String key, String path) {
        return local.addLaunchFile(key, path)
                .fold(error -> launchError(key, error), launches -> launchOk(key, launches));
    }

    /** Switches the recorded game file to another entry in the list. */
    @KremaCommand
    public LocalGameLaunchReply selectLocalGameExecutable(String key, String path) {
        return local.selectExecutable(key, path)
                .fold(error -> launchError(key, error), launches -> launchOk(key, launches));
    }

    /**
     * Resolves a dropped file's path from its bare name when the webview does
     * not expose one. A null path means the page should open the native picker.
     */
    @KremaCommand
    public LocalGameDropReply resolveLocalGameDrop(String key, String name) {
        return local.resolveDrop(key, name).fold(
                error -> new LocalGameDropReply("error", FetchError.uiMessage(error), null),
                found -> new LocalGameDropReply("ok", null, found.getOrElse((String) null)));
    }

    /**
     * Starts the recorded game file and answers with the reloaded library, so
     * the page sees the row's running flag and last-played stamp at once. A
     * second press while the process is alive is an error line, not a second
     * launch.
     */
    @KremaCommand
    public LocalGamesReply playLocalGame(String key) {
        return local.play(key).fold(LocalGameController::playFailure, LocalGameController::ok);
    }

    /**
     * Stops the live launch for a row and answers with the reloaded library,
     * so the Play button can return in the same round-trip. A row this app did
     * not launch is one error line, not a process hunt.
     */
    @KremaCommand
    public LocalGamesReply stopLocalGame(String key) {
        return local.stop(key).fold(LocalGameController::fromError, LocalGameController::ok);
    }

    private static LocalGamesReply ok(List<LocalGame.View> games) {
        return new LocalGamesReply("ok", null, games.toJavaList());
    }

    private static LocalGamesReply fromError(FetchError error) {
        return new LocalGamesReply("error", FetchError.uiMessage(error), java.util.List.of());
    }

    /** A refused launch is one error line; the page keeps the rows it has. */
    private static LocalGamesReply playFailure(FetchError error) {
        return new LocalGamesReply("error", FetchError.uiMessage(error), java.util.List.of());
    }

    private static LocalGameLaunchReply launchOk(String key, LocalGameService.Launches launches) {
        return new LocalGameLaunchReply("ok", null, key,
                launches.files().toJavaList(), launches.games().toJavaList());
    }

    private static LocalGameLaunchReply launchError(String key, FetchError error) {
        return new LocalGameLaunchReply("error", FetchError.uiMessage(error), key,
                java.util.List.of(), java.util.List.of());
    }

    public record LocalGamesReply(
            String status, String error, java.util.List<LocalGame.View> games) {}

    public record LocalGameLaunchReply(
            String status, String error, String key,
            java.util.List<LaunchFile> files,
            java.util.List<LocalGame.View> games) {}

    public record LocalGameDropReply(String status, String error, String path) {}
}
