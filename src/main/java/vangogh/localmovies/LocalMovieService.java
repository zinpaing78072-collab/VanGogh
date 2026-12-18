package vangogh.localmovies;

import io.vavr.collection.List;
import io.vavr.control.Either;
import io.vavr.control.Option;
import vangogh.error.FetchError;
import vangogh.storage.Database;
import vangogh.storage.LocalMovieEpisodeRepository;
import vangogh.storage.LocalMovieRepository;
import vangogh.storage.UserRepository;
import vangogh.storage.model.LocalMovie;
import vangogh.storage.model.LocalMovieDraft;
import vangogh.storage.model.LocalMovieEpisode;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * My Movies: the local video index, the folder/file pickers, the loopback
 * player server, and watch progress.
 *
 * <p>A row is metadata plus a reference to a video where it already lives. A
 * folder import records the folder and the best video inside it; a single-file
 * import records only that file. Nothing is copied.
 *
 * <p>A row has a kind. {@code movie} is today's page: one video, with the folder
 * dropdown choosing another. {@code series} treats the videos as episodes and
 * paints the watch rail; every episode keeps its own position and progress, and
 * the row mirrors the episode the player currently opens.
 *
 * <p>The page sends a path only to record it; playing is addressed by the row
 * key. Everything here is synchronous and disk-local, so the controller may call
 * it from the UI thread. Detection is bounded so a click never walks an entire
 * drive.
 */
public final class LocalMovieService implements AutoCloseable {

    private static final int MAX_KEY = 512;
    private static final int MAX_TITLE = 300;

    private final LocalMovieRepository movies;
    private final LocalMovieEpisodeRepository episodes;
    private final long userId;
    private final Set<Path> allowed = ConcurrentHashMap.newKeySet();
    private final LocalVideoServer server;

    public LocalMovieService(Database database) {
        this.movies = new LocalMovieRepository(database);
        this.episodes = new LocalMovieEpisodeRepository(database);
        this.userId = new UserRepository(database).local()
                .getOrElseThrow(error -> new IllegalStateException(FetchError.uiMessage(error)))
                .id();
        this.server = startServer();
        movies.list(userId).forEach(rows -> rows.forEach(row -> allow(row.file())));
    }

    public String baseUrl() {
        return server == null ? "" : server.baseUrl();
    }

    public boolean isAllowed(Path file) {
        return allowed.contains(file);
    }

    /** Every row, newest first, with its video state read from disk. */
    public Either<FetchError, List<LocalMovie.View>> list() {
        return movies.list(userId)
                .peek(rows -> rows.forEach(row -> allow(row.file())))
                .map(rows -> rows.map(row -> row.view(LocalMovieFiles.state(row))));
    }

    /**
     * Adds a catalogue film as an unlinked row. Nothing is known about its
     * video yet: the detail page's Link video or Link folder action fills the
     * paths later. A duplicate key is a no-op, so the TMDB detail's pill can be
     * pressed twice without creating a second row.
     */
    public Either<FetchError, List<LocalMovie.View>> add(LocalMovieDraft draft) {
        if (draft == null) {
            return Either.left(new FetchError.BadInput("movie", "No movie to add."));
        }
        String key = clean(draft.key(), MAX_KEY);
        if (key.isEmpty()) {
            return Either.left(new FetchError.BadInput(
                    "movie", "The movie has no catalogue id."));
        }
        String title = clean(draft.title(), MAX_TITLE);
        if (title.isEmpty()) {
            title = "Untitled movie";
        }
        return movies.add(userId, key, title, null, null, LocalMovie.MOVIE,
                        Instant.now().getEpochSecond())
                .flatMap(added -> list());
    }

    /**
     * Adds one picked video as a linked single-file row. The same file added
     * twice stays one row because its key is the path.
     */
    public Either<FetchError, List<LocalMovie.View>> addFile(String rawPath) {
        return LocalMovieFiles.singleFile(rawPath).flatMap(file -> {
            String path = file.toString();
            String key = "file:" + path;
            Option<LocalMovie> claimed = movies.byFile(userId, path)
                    .getOrElse(Option.none());
            if (claimed.isDefined()) {
                return claimed.get().key().equals(key)
                        ? list()
                        : Either.<FetchError, List<LocalMovie.View>>left(new FetchError.BadInput(
                                "movie", "That video is already in My Movies."));
            }
            return movies.add(userId, key, LocalMovieFiles.titleOf(file), null, path,
                            LocalMovie.MOVIE, Instant.now().getEpochSecond())
                    .peek(added -> allow(path))
                    .flatMap(added -> list());
        });
    }

    /** A picked folder becomes a movie row (the pre-series default). */
    public Either<FetchError, List<LocalMovie.View>> addFolder(String rawPath) {
        return addFolder(rawPath, LocalMovie.MOVIE);
    }

    /**
     * Adds one folder as a linked row. The folder name supplies the title and
     * the best video inside it is recorded; the same folder added twice stays
     * one row because its key is the path. A series import also indexes every
     * video under the folder as an episode.
     */
    public Either<FetchError, List<LocalMovie.View>> addFolder(String rawPath,
                                                              String rawKind) {
        Path folder = pathOrNull(rawPath);
        if (folder == null) {
            return Either.left(new FetchError.BadInput("folder", "Choose a movie folder first."));
        }
        if (!Files.isDirectory(folder)) {
            return Either.left(new FetchError.BadInput("folder", "Not a folder: " + folder));
        }
        String path = folder.toString();
        String key = "folder:" + path;
        String kind = kindOrMovie(rawKind);
        String file = defaultFile(folder, kind);
        return movies.add(userId, key, prettyTitle(folder), path, file, kind,
                        Instant.now().getEpochSecond())
                .flatMap(added -> movies.setKind(userId, key, kind))
                .peek(changed -> allow(file))
                .flatMap(changed -> syncEpisodes(key, folder, file, kind))
                .flatMap(changed -> list());
    }

    /**
     * Links an existing row to a folder or a single video. A folder records the
     * folder and its best video; a file records only that file, so the picker
     * cannot grow into every video beside it. A blank kind keeps the row's
     * current layout; a supplied kind switches it in the same round-trip.
     */
    public Either<FetchError, List<LocalMovie.View>> link(String key, String rawPath) {
        return link(key, rawPath, null);
    }

    public Either<FetchError, List<LocalMovie.View>> link(String key, String rawPath,
                                                          String rawKind) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("movie", "No movie to link."));
        }
        Path target = pathOrNull(rawPath);
        if (target == null) {
            return Either.left(new FetchError.BadInput("movie", "Choose a video or folder first."));
        }
        return movies.find(userId, key).flatMap(found -> found
                .map(row -> linkRow(row, target, rawKind))
                .getOrElse(Either.left(new FetchError.BadInput(
                        "movie", "That movie is not in My Movies."))));
    }

    private Either<FetchError, List<LocalMovie.View>> linkRow(LocalMovie row, Path target,
                                                              String rawKind) {
        String key = row.key();
        String kind = kindOrMovie(rawKind == null || rawKind.isBlank() ? row.kind() : rawKind);
        if (Files.isDirectory(target)) {
            String path = target.toString();
            String file = defaultFile(target, kind);
            Option<LocalMovie> claimed = file == null
                    ? Option.none()
                    : movies.byFile(userId, file).getOrElse(Option.none());
            if (claimed.isDefined() && !key.equals(claimed.get().key())) {
                return Either.left(new FetchError.BadInput(
                        "movie", "That video is already in My Movies."));
            }
            return movies.link(userId, key, path, file)
                    .peek(changed -> allow(file))
                    .flatMap(changed -> changed == 0
                            ? Either.<FetchError, List<LocalMovie.View>>left(
                                    new FetchError.BadInput("movie", "That movie is not in My Movies."))
                            : movies.setKind(userId, key, kind))
                    .flatMap(changed -> syncEpisodes(key, target, file, kind))
                    .flatMap(changed -> list());
        }
        if (!Files.isRegularFile(target)) {
            return Either.left(new FetchError.BadInput(
                    "movie", "That path is gone: " + target));
        }
        return LocalMovieFiles.singleFile(target.toString()).flatMap(file -> {
            String path = file.toString();
            Option<LocalMovie> claimed = movies.byFile(userId, path)
                    .getOrElse(Option.none());
            if (claimed.isDefined() && !key.equals(claimed.get().key())) {
                return Either.<FetchError, List<LocalMovie.View>>left(new FetchError.BadInput(
                        "movie", "That video is already in My Movies."));
            }
            return movies.link(userId, key, null, path)
                    .peek(changed -> allow(path))
                    .flatMap(changed -> changed == 0
                            ? Either.<FetchError, List<LocalMovie.View>>left(
                                    new FetchError.BadInput("movie", "That movie is not in My Movies."))
                            : movies.setKind(userId, key, kind))
                    .flatMap(changed -> syncEpisodes(key, null, path, kind))
                    .flatMap(changed -> list());
        });
    }

    /**
     * Every video the detail may offer, with the selected one flagged, plus the
     * reloaded library so the page paints the row's recorded file in the same
     * round-trip. A folder row lists the folder's videos; a single-file row
     * lists only itself. A series lists its episodes instead.
     */
    public Either<FetchError, Picker> files(String key) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("movie", "No movie to inspect."));
        }
        return movies.find(userId, key).flatMap(found -> found
                .map(row -> filesFor(row).flatMap(files ->
                        list().map(rows -> new Picker(rows, files))))
                .getOrElse(Either.left(new FetchError.BadInput(
                        "movie", "That movie is not in My Movies."))));
    }

    /** Moves the player to another video from the row's picker. */
    public Either<FetchError, Picker> selectFile(String key, String rawPath) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("movie", "No movie to change."));
        }
        return movies.find(userId, key).flatMap(found -> found
                .map(row -> choose(row, rawPath)
                        .flatMap(file -> movies.setFile(userId, key, file.toString())
                                .peek(changed -> allow(file))
                                .flatMap(changed -> changed == 0
                                        ? Either.<FetchError, Picker>left(new FetchError.BadInput(
                                                "movie", "That movie is not in My Movies."))
                                        : files(key))))
                .getOrElse(Either.left(new FetchError.BadInput(
                        "movie", "That movie is not in My Movies."))));
    }

    /**
     * Records the position the player last showed. Called sparsely while the
     * film runs and once when the pane closes, so reopening resumes there.
     */
    public Either<FetchError, List<LocalMovie.View>> saveProgress(
            String key, int positionSeconds, int durationSeconds) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("movie", "No movie to update."));
        }
        return movies.saveProgress(userId, key, positionSeconds, durationSeconds,
                        Instant.now().getEpochSecond())
                .flatMap(changed -> list());
    }

    /** Drops one row; the video on disk is untouched. */
    public Either<FetchError, List<LocalMovie.View>> remove(String key) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("movie", "No movie to remove."));
        }
        return episodes.removeAll(userId, key)
                .flatMap(removed -> movies.remove(userId, key))
                .flatMap(removed -> list());
    }

    // --------------------------------------------------------------- series

    /** The row's episodes, with the selected one flagged. */
    public Either<FetchError, Series> episodes(String key) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("movie", "No movie to inspect."));
        }
        return movies.find(userId, key).flatMap(found -> found
                .map(this::episodesFor)
                .getOrElse(Either.left(new FetchError.BadInput(
                        "movie", "That movie is not in My Movies."))));
    }

    private Either<FetchError, Series> episodesFor(LocalMovie row) {
        List<LocalMovieEpisode> rows = episodes.list(userId, row.key())
                .getOrElse(List.empty());
        if (!rows.isEmpty() || !LocalMovie.SERIES.equals(row.kind())) {
            return series(row.key());
        }
        // A series row from before the episode table (or one whose folder only
        // now has videos) indexes itself once.
        return syncEpisodes(row.key(), pathOrNull(row.folder()), row.file(),
                LocalMovie.SERIES)
                .flatMap(changed -> series(row.key()));
    }

    /** Switches a row between a film and a series in one round-trip. */
    public Either<FetchError, Series> setKind(String key, String rawKind, String rawPath) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("movie", "No movie to change."));
        }
        String kind = kindOrMovie(rawKind);
        return movies.find(userId, key).flatMap(found -> found
                .map(row -> movies.setKind(userId, key, kind)
                        .flatMap(changed -> changed == 0
                                ? Either.<FetchError, Integer>left(new FetchError.BadInput(
                                        "movie", "That movie is not in My Movies."))
                                : Either.right(changed))
                        .flatMap(changed -> LocalMovie.SERIES.equals(kind)
                                ? syncEpisodes(key, pathOrNull(row.folder()), row.file(), kind)
                                : chooseRemainingFile(row, rawPath))
                        .flatMap(changed -> series(key)))
                .getOrElse(Either.left(new FetchError.BadInput(
                        "movie", "That movie is not in My Movies."))));
    }

    /**
     * Reorders a series' rail. The caller sends the same episode paths in the
     * new order: the set must match what is stored, so a stale page can never
     * drop or invent an episode. Only the ordinals move; no file on disk is
     * touched and every episode keeps its own progress and selected flag.
     */
    public Either<FetchError, Series> reorderEpisodes(String key,
                                                      java.util.List<String> rawPaths) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("movie", "No episode order to save."));
        }
        if (rawPaths == null || rawPaths.isEmpty()) {
            return Either.left(new FetchError.BadInput("movie", "Choose at least one episode."));
        }
        return movies.find(userId, key).flatMap(found -> found
                .map(row -> {
                    if (!LocalMovie.SERIES.equals(row.kind())) {
                        return Either.<FetchError, Series>left(new FetchError.BadInput(
                                "movie", "Switch this movie to a TV series first."));
                    }
                    return episodes.list(userId, key).flatMap(rows -> {
                        java.util.List<String> stored = rows
                                .map(LocalMovieEpisode::path)
                                .toJavaList();
                        java.util.ArrayList<String> ordered = new ArrayList<>();
                        for (String raw : rawPaths) {
                            String path = absolute(raw);
                            if (path.isEmpty() || ordered.contains(path)) {
                                return Either.<FetchError, Series>left(new FetchError.BadInput(
                                        "movie", "That episode order is out of date."));
                            }
                            ordered.add(path);
                        }
                        if (ordered.size() != stored.size() || !ordered.containsAll(stored)) {
                            return Either.<FetchError, Series>left(new FetchError.BadInput(
                                    "movie", "That episode order is out of date."));
                        }
                        return saveEpisodes(key, ordered).flatMap(changed -> series(key));
                    });
                })
                .getOrElse(Either.left(new FetchError.BadInput(
                        "movie", "That movie is not in My Movies."))));
    }

    /**
     * Adds dropped or picked videos to a series. New paths join in natural
     * order after the episodes already on the rail, so a custom order the
     * viewer arranged by hand survives adding another episode. A movie row
     * refuses: the page toggles it to a series first.
     */
    public Either<FetchError, Series> addEpisodes(String key,
                                                  java.util.List<String> rawPaths) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("movie", "No movie to change."));
        }
        return movies.find(userId, key).flatMap(found -> found
                .map(row -> {
                    if (!LocalMovie.SERIES.equals(row.kind())) {
                        return Either.<FetchError, Series>left(new FetchError.BadInput(
                                "movie", "Switch this movie to a TV series first."));
                    }
                    if (rawPaths == null || rawPaths.isEmpty()) {
                        return Either.<FetchError, Series>left(new FetchError.BadInput(
                                "movie", "Choose at least one video."));
                    }
                    return validVideos(rawPaths).flatMap(paths -> {
                        java.util.List<String> merged = episodePaths(row, paths);
                        String selected = row.file();
                        if (selected == null || selected.isBlank()) {
                            selected = merged.isEmpty() ? null : merged.get(0);
                        }
                        String first = selected;
                        return saveEpisodes(key, merged)
                                .flatMap(changed -> first == null
                                        ? Either.<FetchError, Integer>right(changed)
                                        : movies.setFile(userId, key, first))
                                .peek(changed -> merged.forEach(this::allow))
                                .flatMap(changed -> series(key));
                    });
                })
                .getOrElse(Either.left(new FetchError.BadInput(
                        "movie", "That movie is not in My Movies."))));
    }

    /** Moves the player to one episode and mirrors its stored position. */
    public Either<FetchError, Series> selectEpisode(String key, String rawPath) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("movie", "No episode to open."));
        }
        String path = absolute(rawPath);
        return movies.find(userId, key).flatMap(found -> found
                .map(row -> episodes.list(userId, key).flatMap(rows -> rows
                        .find(episode -> episode.path().equals(path))
                        .map(episode -> movies.setFile(userId, key, path)
                                .peek(changed -> allow(path))
                                .flatMap(changed -> movies.restoreProgress(userId, key,
                                        episode.positionSeconds(),
                                        episode.durationSeconds(),
                                        episode.lastWatchedAt()))
                                .flatMap(changed -> series(key)))
                        .getOrElse(Either.left(new FetchError.BadInput(
                                "movie", "That episode is not in this series.")))))
                .getOrElse(Either.left(new FetchError.BadInput(
                        "movie", "That movie is not in My Movies."))));
    }

    /**
     * Records an episode's position. The row mirrors it only while that
     * episode is still the selected one: switching episodes unmounts the old
     * player, whose last progress save must never point the row back at the
     * episode the viewer just left. A save for an episode that has since been
     * removed from the rail is ignored.
     */
    public Either<FetchError, Series> saveEpisodeProgress(String key, String rawPath,
                                                          int position, int duration) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("movie", "No episode to update."));
        }
        if (duration <= 0) {
            return series(key);
        }
        String path = absolute(rawPath);
        long now = Instant.now().getEpochSecond();
        return movies.find(userId, key).flatMap(found -> found
                .map(row -> episodes.list(userId, key)
                        .flatMap(rows -> rows.find(episode -> episode.path().equals(path))
                                .map(episode -> episodes.saveProgress(
                                                userId, key, path, position, duration, now)
                                        .flatMap(changed -> path.equals(row.file())
                                                ? movies.saveProgress(
                                                        userId, key, position, duration, now)
                                                : Either.<FetchError, Integer>right(0))
                                        .flatMap(changed -> series(key)))
                                .getOrElse(() -> series(key))))
                .getOrElse(Either.left(new FetchError.BadInput(
                        "movie", "That movie is not in My Movies."))));
    }

    /**
     * Drops one episode from a series' rail; the video on disk is untouched.
     * The remaining episodes are renumbered, and when the removed video was
     * the selected one the row moves to the episode that takes its place (the
     * first one left, or no file at all when the rail is now empty).
     */
    public Either<FetchError, Series> removeEpisode(String key, String rawPath) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("movie", "No episode to remove."));
        }
        String path = absolute(rawPath);
        return movies.find(userId, key).flatMap(found -> found
                .map(row -> episodes.list(userId, key).flatMap(rows -> {
                    java.util.List<LocalMovieEpisode> remaining = new ArrayList<>();
                    int removedIndex = -1;
                    for (LocalMovieEpisode episode : rows) {
                        if (episode.path().equals(path)) {
                            removedIndex = remaining.size();
                            continue;
                        }
                        remaining.add(episode);
                    }
                    if (removedIndex < 0) {
                        return Either.<FetchError, LocalMovieService.Series>left(
                                new FetchError.BadInput(
                                        "movie", "That episode is not in this series."));
                    }
                    java.util.List<String> paths = remaining.stream()
                            .map(LocalMovieEpisode::path)
                            .toList();
                    LocalMovieEpisode next = remaining.isEmpty()
                            ? null
                            : remaining.get(Math.min(removedIndex, remaining.size() - 1));
                    boolean wasSelected = path.equals(row.file());
                    return saveEpisodes(key, paths).flatMap(changed -> {
                        if (!wasSelected) {
                            return series(key);
                        }
                        if (next == null) {
                            return movies.setFile(userId, key, null)
                                    .flatMap(cleared -> movies.restoreProgress(
                                            userId, key, 0, 0, 0))
                                    .flatMap(cleared -> series(key));
                        }
                        return movies.setFile(userId, key, next.path())
                                .flatMap(moved -> movies.restoreProgress(userId, key,
                                        next.positionSeconds(), next.durationSeconds(),
                                        next.lastWatchedAt()))
                                .flatMap(moved -> series(key));
                    });
                }))
                .getOrElse(Either.left(new FetchError.BadInput(
                        "movie", "That movie is not in My Movies."))));
    }

    /**
     * Turns a dropped file's bare name into a path by matching it inside the
     * row's folder. An empty answer means the page should open the picker.
     */
    public Either<FetchError, String> resolveDrop(String key, String name) {
        if (key == null || key.isBlank() || name == null || name.isBlank()) {
            return Either.right("");
        }
        return movies.find(userId, key).flatMap(found -> found
                .map(row -> Either.<FetchError, String>right(findByName(row, name)))
                .getOrElse(Either.right("")));
    }

    private String findByName(LocalMovie row, String name) {
        Path file = pathOrNull(row.file());
        if (file != null && LocalMovieFiles.nameOf(file).equalsIgnoreCase(name)) {
            return file.toString();
        }
        Path folder = pathOrNull(row.folder());
        if (folder == null && file != null) {
            folder = file.getParent();
        }
        if (folder == null) {
            return "";
        }
        if (folder == null) {
            return "";
        }
        for (String path : LocalMovieFiles.candidates(folder)) {
            Path candidate = pathOrNull(path);
            if (candidate != null
                    && LocalMovieFiles.nameOf(candidate).equalsIgnoreCase(name)) {
                return path;
            }
        }
        return "";
    }

    // ---------------------------------------------------------------- picker

    private Either<FetchError, List<LocalMovieFile>> filesFor(LocalMovie row) {
        if (LocalMovie.SERIES.equals(row.kind())) {
            return episodes.list(userId, row.key()).map(rows -> rows.map(episode -> {
                Path file = pathOrNull(episode.path());
                allow(episode.path());
                return new LocalMovieFile(episode.path(),
                        file == null ? episode.title() : LocalMovieFiles.nameOf(file),
                        episode.title(), false,
                        episode.path().equals(row.file()), false);
            }));
        }
        Path folder = pathOrNull(row.folder());
        Path selected = pathOrNull(row.file());
        ArrayList<String> candidates = new ArrayList<>();
        if (folder != null) {
            candidates.addAll(LocalMovieFiles.candidates(folder));
        }
        if (selected != null) {
            candidates.add(selected.toString());
        }
        String recommended = folder != null
                ? LocalMovieFiles.detect(folder).getOrElse((String) null)
                : row.file();
        List<String> merged = List.ofAll(LocalMovieFiles.merge(candidates));
        return Either.right(merged.map(path -> file(row, folder, path, recommended)));
    }

    private LocalMovieFile file(LocalMovie row, Path folder, String path, String recommended) {
        Path file = pathOrNull(path);
        String name = file == null ? "" : fileName(file);
        String relative = file == null
                ? name
                : LocalMovieFiles.relativeLabel(folder, file);
        boolean selected = path != null && path.equals(row.file());
        boolean isRecommended = path != null && path.equals(recommended);
        allow(path);
        return new LocalMovieFile(path, name, relative, folder == null,
                selected, isRecommended);
    }

    /** Accepts a file already saved for the row, an episode, or a folder file. */
    private Either<FetchError, Path> choose(LocalMovie row, String rawPath) {
        Path folder = pathOrNull(row.folder());
        Path candidate = pathOrNull(rawPath);
        if (candidate == null) {
            return Either.left(new FetchError.BadInput("movie", "That video is not readable."));
        }
        boolean knownEpisode = episodes.list(userId, row.key())
                .getOrElse(List.empty())
                .exists(episode -> episode.path().equals(candidate.toString()));
        if (knownEpisode) {
            if (!Files.isRegularFile(candidate) || !LocalMovieFiles.isVideo(candidate)) {
                return Either.left(new FetchError.BadInput(
                        "movie", "That file is gone: " + candidate));
            }
            return Either.right(candidate);
        }
        return folder != null
                ? LocalMovieFiles.validate(folder, rawPath)
                : LocalMovieFiles.singleFile(rawPath);
    }

    // ------------------------------------------------------------- episodes

    /** Indexes (or re-indexes) a folder's videos as episodes. */
    private Either<FetchError, Integer> syncEpisodes(String key, Path folder, String selected,
                                                     String kind) {
        if (!LocalMovie.SERIES.equals(kind)) {
            return Either.right(0);
        }
        java.util.List<String> paths = episodePaths(key, folder, selected);
        return saveEpisodes(key, paths);
    }

    private Either<FetchError, Integer> saveEpisodes(String key, java.util.List<String> paths) {
        long now = Instant.now().getEpochSecond();
        List<LocalMovieEpisode> rows = List.ofAll(paths)
                .zipWithIndex((path, index) -> {
                    Path file = pathOrNull(path);
                    String title = file == null
                            ? "Episode " + (index + 1)
                            : LocalMovieFiles.titleOf(file);
                    return new LocalMovieEpisode(path, title, index + 1, now,
                            0, 0, 0, 0.0);
                });
        paths.forEach(this::allow);
        return episodes.saveAll(userId, key, rows);
    }

    /**
     * The episode set a folder sync produces: every episode already stored in
     * its current order (so a custom arranged order survives a re-link), then
     * every new video the folder holds and the recorded file in natural order,
     * and every stored episode (so videos dropped from outside the folder
     * survive too).
     */
    private java.util.List<String> episodePaths(String key, Path folder, String selected) {
        java.util.ArrayList<String> paths = new java.util.ArrayList<>();
        episodes.list(userId, key).getOrElse(List.empty())
                .forEach(episode -> addUnique(paths, episode.path()));
        java.util.ArrayList<String> fresh = new java.util.ArrayList<>();
        if (folder != null) {
            fresh.addAll(LocalMovieFiles.candidates(folder));
        }
        if (selected != null && !selected.isBlank()) {
            fresh.add(selected);
        }
        LocalMovieFiles.naturalOrder(fresh).forEach(path -> addUnique(paths, path));
        return paths;
    }

    private java.util.List<String> episodePaths(LocalMovie row, java.util.List<String> added) {
        java.util.ArrayList<String> paths = new java.util.ArrayList<>();
        if (row.file() != null && !row.file().isBlank()) {
            addUnique(paths, row.file());
        }
        episodes.list(userId, row.key()).getOrElse(List.empty())
                .forEach(episode -> addUnique(paths, episode.path()));
        LocalMovieFiles.naturalOrder(added).forEach(path -> addUnique(paths, path));
        return paths;
    }

    private static void addUnique(java.util.List<String> paths, String raw) {
        String path = absolute(raw);
        if (!path.isEmpty() && !paths.contains(path)) {
            paths.add(path);
        }
    }

    /**
     * When a series becomes a movie, the chosen episode becomes the film. A blank
     * choice keeps the current file, falling back to the first episode so the
     * row never turns up unlinked.
     */
    private Either<FetchError, Integer> chooseRemainingFile(LocalMovie row, String rawPath) {
        if (rawPath != null && !rawPath.isBlank()) {
            return choose(row, rawPath).flatMap(file -> {
                allow(file);
                return movies.setFile(userId, row.key(), file.toString());
            });
        }
        if (row.file() != null && !row.file().isBlank()) {
            return Either.right(0);
        }
        Option<LocalMovieEpisode> first = episodes.list(userId, row.key())
                .getOrElse(List.empty())
                .headOption();
        return first
                .map(episode -> movies.setFile(userId, row.key(), episode.path()))
                .getOrElse(Either.<FetchError, Integer>right(0));
    }

    private Either<FetchError, java.util.List<String>> validVideos(
            java.util.List<String> rawPaths) {
        ArrayList<String> paths = new ArrayList<>();
        for (String raw : rawPaths) {
            Path path = pathOrNull(raw);
            if (path == null || !Files.isRegularFile(path) || !LocalMovieFiles.isVideo(path)) {
                return Either.left(new FetchError.BadInput(
                        "movie", "Not a video: " + raw));
            }
            paths.add(path.toString());
        }
        return Either.right(LocalMovieFiles.naturalOrder(paths));
    }

    private Either<FetchError, Series> series(String key) {
        return episodes.list(userId, key).flatMap(rows -> list().flatMap(movieRows ->
                movieRows.find(row -> row.key().equals(key))
                        .map(row -> Either.<FetchError, Series>right(
                                new Series(movieRows, episodeViews(row, rows))))
                        .getOrElse(Either.left(new FetchError.BadInput(
                                "movie", "That movie is not in My Movies.")))));
    }

    private List<LocalMovieEpisode.View> episodeViews(LocalMovie.View row,
                                                       List<LocalMovieEpisode> rows) {
        return rows.map(episode -> {
            Path path = pathOrNull(episode.path());
            boolean ready = path != null && Files.isRegularFile(path)
                    && LocalMovieFiles.isVideo(path);
            allow(episode.path());
            return episode.view(episode.path().equals(row.file()),
                    ready ? "ready" : "missing");
        });
    }

    // ---------------------------------------------------------------- helpers

    private void allow(String raw) {
        allow(pathOrNull(raw));
    }

    private void allow(Path file) {
        if (file != null) {
            allowed.add(file);
        }
    }

    /**
     * The video an import starts on. A series opens its naturally first episode,
     * so "Episode 2" beats "Episode 10"; a film keeps the shallowest, shortest
     * path so a trailer in an "extras" subfolder never wins.
     */
    private static String defaultFile(Path folder, String kind) {
        if (LocalMovie.SERIES.equals(kind)) {
            java.util.List<String> natural =
                    LocalMovieFiles.naturalOrder(LocalMovieFiles.candidates(folder));
            if (!natural.isEmpty()) {
                return natural.get(0);
            }
        }
        return LocalMovieFiles.detect(folder).getOrElse((String) null);
    }

    private static String kindOrMovie(String rawKind) {
        return LocalMovie.SERIES.equalsIgnoreCase(rawKind == null ? "" : rawKind.trim())
                ? LocalMovie.SERIES
                : LocalMovie.MOVIE;
    }

    private static String absolute(String raw) {
        Path path = pathOrNull(raw);
        return path == null ? "" : path.toString();
    }

    private static String clean(String value, int max) {
        if (value == null) {
            return "";
        }
        String trimmed = value.strip();
        return trimmed.length() <= max ? trimmed : trimmed.substring(0, max);
    }

    private static Path pathOrNull(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return Path.of(raw).toAbsolutePath().normalize();
        } catch (RuntimeException badPath) {
            return null;
        }
    }

    private static String fileName(Path path) {
        return path.getFileName() == null ? "" : path.getFileName().toString();
    }

    private static String prettyTitle(Path folder) {
        String name = fileName(folder);
        // Film folders are usually "Title (Year)"; the year is not a title word
        // and the row has no year column to keep it in.
        String title = name.replace('_', ' ')
                .replaceAll("\\s*\\((?:19|20)\\d{2}\\)\\s*$", "")
                .replaceAll("\\s+", " ")
                .trim();
        return title.isEmpty() ? "Untitled movie" : title;
    }

    private LocalVideoServer startServer() {
        try {
            return LocalVideoServer.start(this::isAllowed);
        } catch (IOException error) {
            // Playing is impossible without the server, but the library,
            // linking and progress still work.
            return null;
        }
    }

    @Override
    public void close() {
        if (server != null) server.close();
    }

    /** The video picker plus the reloaded library for the same reply. */
    public record Picker(List<LocalMovie.View> movies, List<LocalMovieFile> files) {}

    /** The episode rail plus the reloaded library for the same reply. */
    public record Series(List<LocalMovie.View> movies,
                         List<LocalMovieEpisode.View> episodes) {}
}
