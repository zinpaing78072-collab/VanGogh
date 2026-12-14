package vangogh.controller;

import build.krema.core.KremaCommand;
import io.vavr.collection.List;
import vangogh.error.FetchError;
import vangogh.localmovies.LocalMovieFile;
import vangogh.localmovies.LocalMovieService;
import vangogh.storage.model.LocalMovie;
import vangogh.storage.model.LocalMovieDraft;
import vangogh.storage.model.LocalMovieEpisode;

/**
 * My Movies' IPC surface.
 *
 * <p>Every command is a synchronous SQLite or bounded-disk call on the UI
 * thread, so there is no generation or drain: a write returns the reloaded
 * library in one reply. The reply also carries the loopback server's base URL,
 * because the page needs it to hand a video to the player.
 *
 * <p>The page sends a folder or file path only to record it. Playing is
 * addressed by row key: {@code loadLocalMovieFiles} lists the videos and
 * {@code selectLocalMovieFile} writes the player's choice onto the row.
 */
public class LocalMovieController {

    private final LocalMovieService local;

    public LocalMovieController(LocalMovieService local) {
        this.local = local;
    }

    /** Every row, newest first, with its video state and the player's base URL. */
    @KremaCommand
    public LocalMoviesReply loadLocalMovies() {
        return local.list().fold(this::fromError, this::ok);
    }

    /** Adds a catalogue film as an unlinked row (the TMDB detail's pill). */
    @KremaCommand
    public LocalMoviesReply addLocalMovie(LocalMovieDraft draft) {
        return local.add(draft).fold(this::fromError, this::ok);
    }

    /** Adds one picked video as a single-file row. */
    @KremaCommand
    public LocalMoviesReply addLocalMovieFile(String path) {
        return local.addFile(path).fold(this::fromError, this::ok);
    }

    /**
     * Adds one picked folder; its best video becomes the selected file. {@code
     * kind} is "series" when the folder is a season and "movie" (or blank) for
     * a film folder.
     */
    @KremaCommand
    public LocalMoviesReply addLocalMovieFolder(String path, String kind) {
        return local.addFolder(path, kind).fold(this::fromError, this::ok);
    }

    /**
     * Links (or re-links) an existing row to a folder or a single video. A
     * supplied {@code kind} switches the row to a series or back in the same
     * round-trip; blank keeps the current layout.
     */
    @KremaCommand
    public LocalMoviesReply linkLocalMovie(String key, String path, String kind) {
        return local.link(key, path, kind).fold(this::fromError, this::ok);
    }

    @KremaCommand
    public LocalMoviesReply removeLocalMovie(String key) {
        return local.remove(key).fold(this::fromError, this::ok);
    }

    /** Every video the detail can offer, plus the reloaded library. */
    @KremaCommand
    public LocalMovieFilesReply loadLocalMovieFiles(String key) {
        return local.files(key).fold(
                error -> filesError(key, error),
                files -> filesOk(key, files));
    }

    /** Switches the player to another video from the picker. */
    @KremaCommand
    public LocalMovieFilesReply selectLocalMovieFile(String key, String path) {
        return local.selectFile(key, path).fold(
                error -> filesError(key, error),
                files -> filesOk(key, files));
    }

    /** Records the position the player last showed. */
    @KremaCommand
    public LocalMoviesReply saveLocalMovieProgress(String key, int position, int duration) {
        return local.saveProgress(key, position, duration).fold(this::fromError, this::ok);
    }

    // ----------------------------------------------------------- series

    /** The episode rail, in display order, with the selected one flagged. */
    @KremaCommand
    public LocalMovieEpisodesReply loadLocalMovieEpisodes(String key) {
        return local.episodes(key).fold(
                error -> episodesError(key, error),
                series -> episodesOk(key, series));
    }

    /**
     * Switches a row between a film and a series. When it becomes a film again,
     * {@code path} is the episode that stays as the movie's video; blank keeps
     * the current one.
     */
    @KremaCommand
    public LocalMovieEpisodesReply setLocalMovieKind(String key, String kind, String path) {
        return local.setKind(key, kind, path).fold(
                error -> episodesError(key, error),
                series -> episodesOk(key, series));
    }

    /** Adds dropped or picked videos to a series and renumbers the rail. */
    @KremaCommand
    public LocalMovieEpisodesReply addLocalMovieEpisodes(
            String key, java.util.List<String> paths) {
        return local.addEpisodes(key, paths).fold(
                error -> episodesError(key, error),
                series -> episodesOk(key, series));
    }

    /** Opens one episode and mirrors its stored position onto the row. */
    @KremaCommand
    public LocalMovieEpisodesReply selectLocalMovieEpisode(String key, String path) {
        return local.selectEpisode(key, path).fold(
                error -> episodesError(key, error),
                series -> episodesOk(key, series));
    }

    /** Records an episode's position; the row and the rail both update. */
    @KremaCommand
    public LocalMovieEpisodesReply saveLocalMovieEpisodeProgress(
            String key, String path, int position, int duration) {
        return local.saveEpisodeProgress(key, path, position, duration).fold(
                error -> episodesError(key, error),
                series -> episodesOk(key, series));
    }

    /**
     * Turns a dropped file's bare name into a path. An empty path means the
     * page should fall back to the native picker.
     */
    @KremaCommand
    public LocalMovieDropReply resolveLocalMovieDrop(String key, String name) {
        return local.resolveDrop(key, name).fold(
                error -> new LocalMovieDropReply("error", FetchError.uiMessage(error), null),
                path -> new LocalMovieDropReply(
                        "ok", null, path == null || path.isBlank() ? null : path));
    }

    private LocalMoviesReply ok(List<LocalMovie.View> movies) {
        return new LocalMoviesReply("ok", null, local.baseUrl(), movies.toJavaList());
    }

    private LocalMoviesReply fromError(FetchError error) {
        return new LocalMoviesReply(
                "error", FetchError.uiMessage(error), local.baseUrl(), java.util.List.of());
    }

    private LocalMovieFilesReply filesOk(String key, LocalMovieService.Picker files) {
        return new LocalMovieFilesReply("ok", null, key,
                files.files().toJavaList(), files.movies().toJavaList());
    }

    private LocalMovieFilesReply filesError(String key, FetchError error) {
        return new LocalMovieFilesReply("error", FetchError.uiMessage(error), key,
                java.util.List.of(), java.util.List.of());
    }

    private LocalMovieEpisodesReply episodesOk(String key, LocalMovieService.Series series) {
        return new LocalMovieEpisodesReply("ok", null, key,
                series.episodes().toJavaList(), series.movies().toJavaList());
    }

    private LocalMovieEpisodesReply episodesError(String key, FetchError error) {
        return new LocalMovieEpisodesReply("error", FetchError.uiMessage(error), key,
                java.util.List.of(), java.util.List.of());
    }

    public record LocalMoviesReply(
            String status, String error, String baseUrl,
            java.util.List<LocalMovie.View> movies) {}

    public record LocalMovieFilesReply(
            String status, String error, String key,
            java.util.List<LocalMovieFile> files,
            java.util.List<LocalMovie.View> movies) {}

    public record LocalMovieEpisodesReply(
            String status, String error, String key,
            java.util.List<LocalMovieEpisode.View> episodes,
            java.util.List<LocalMovie.View> movies) {}

    public record LocalMovieDropReply(String status, String error, String path) {}
}
