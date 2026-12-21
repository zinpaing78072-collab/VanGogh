package vangogh.controller;

import build.krema.core.CommandRegistry;
import build.krema.core.ipc.IpcHandler;
import build.krema.core.util.Json;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.localmovies.LocalMovieService;
import vangogh.storage.Database;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;

/**
 * My Movies' IPC seam.
 *
 * <p>The page never constructs a row: it sends a path and the controller
 * answers with the reloaded library and the player server's base URL. The test
 * drives the real {@link CommandRegistry} so an argument rename that would
 * arrive as null fails here instead of in the window.
 */
class LocalMovieControllerTest {

    @TempDir
    Path temp;

    private Database database;
    private LocalMovieService service;

    private LocalMovieController controller() {
        database = Database.open(temp.resolve("movies.db"));
        service = new LocalMovieService(database);
        return new LocalMovieController(service);
    }

    private CommandRegistry registry(LocalMovieController controller) {
        CommandRegistry registry = new CommandRegistry();
        registry.register(controller);
        return registry;
    }

    private Object invoke(CommandRegistry registry, String command, Object args) throws Exception {
        return registry.invoke(new IpcHandler.IpcRequest(command, Json.mapper().valueToTree(args)));
    }

    @AfterEach
    void close() {
        if (service != null) service.close();
        if (database != null) database.close();
    }

    @Test
    void loadOnAnEmptyIndexAnswersOkWithNoMovies() {
        LocalMovieController.LocalMoviesReply reply = controller().loadLocalMovies();

        assertEquals("ok", reply.status());
        assertNull(reply.error());
        assertEquals(java.util.List.of(), reply.movies());
        assertFalse(reply.baseUrl().isBlank(), "the player server should be running");
    }

    @Test
    void aPickedFolderBecomesAReadyRowThroughTheCommand() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("Spirited Away"));
        Path film = folder.resolve("spirited.mp4");
        Files.write(film, "video".getBytes(StandardCharsets.UTF_8));

        CommandRegistry registry = registry(controller());
        var added = (LocalMovieController.LocalMoviesReply) invoke(
                registry, "addLocalMovieFolder", java.util.Map.of("path", folder.toString()));

        assertEquals("ok", added.status());
        assertEquals(1, added.movies().size());
        var row = added.movies().get(0);
        assertEquals("folder:" + folder, row.key());
        assertEquals("Spirited Away", row.title());
        assertEquals("ready", row.state());
        assertEquals(film.toString(), row.file());
    }

    @Test
    void aCatalogueFilmIsAddedUnlinkedThroughTheCommand() throws Exception {
        CommandRegistry registry = registry(controller());
        var added = (LocalMovieController.LocalMoviesReply) invoke(
                registry, "addLocalMovie",
                java.util.Map.of("key", "tmdb:27205", "title", "Inception"));

        assertEquals("ok", added.status());
        assertEquals(1, added.movies().size());
        var row = added.movies().get(0);
        assertEquals("tmdb:27205", row.key());
        assertEquals("Inception", row.title());
        assertNull(row.folder());
        assertNull(row.file());
        assertEquals("unlinked", row.state());

        var again = (LocalMovieController.LocalMoviesReply) invoke(
                registry, "addLocalMovie",
                java.util.Map.of("key", "tmdb:27205", "title", "Inception"));
        assertEquals("ok", again.status());
        assertEquals(1, again.movies().size(), "adding the same film stays one row");
    }

    @Test
    void theFileCommandsListAndSwitchAVideo() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("Two Cuts"));
        Path first = folder.resolve("a.mp4");
        Path second = folder.resolve("b.mp4");
        Files.write(first, "video".getBytes(StandardCharsets.UTF_8));
        Files.write(second, "video".getBytes(StandardCharsets.UTF_8));

        CommandRegistry registry = registry(controller());
        var added = (LocalMovieController.LocalMoviesReply) invoke(
                registry, "addLocalMovieFolder", java.util.Map.of("path", folder.toString()));
        String key = added.movies().get(0).key();

        var listed = (LocalMovieController.LocalMovieFilesReply) invoke(
                registry, "loadLocalMovieFiles", java.util.Map.of("key", key));
        assertEquals("ok", listed.status());
        assertEquals(2, listed.files().size());
        assertEquals(key, listed.key());
        assertTrue(listed.files().stream().anyMatch(file -> file.selected()));

        var switched = (LocalMovieController.LocalMovieFilesReply) invoke(
                registry, "selectLocalMovieFile",
                java.util.Map.of("key", key, "path", second.toString()));
        assertEquals("ok", switched.status());
        assertEquals(second.toString(), switched.movies().get(0).file());
        assertEquals(second.toString(), switched.files().stream()
                .filter(file -> file.selected()).findFirst().orElseThrow().path());
    }

    @Test
    void progressIsRecordedThroughTheCommand() throws Exception {
        Path file = temp.resolve("film.webm");
        Files.write(file, "video".getBytes(StandardCharsets.UTF_8));

        CommandRegistry registry = registry(controller());
        var added = (LocalMovieController.LocalMoviesReply) invoke(
                registry, "addLocalMovieFile", java.util.Map.of("path", file.toString()));
        String key = added.movies().get(0).key();

        var watched = (LocalMovieController.LocalMoviesReply) invoke(
                registry, "saveLocalMovieProgress",
                java.util.Map.of("key", key, "position", 300, "duration", 600));
        assertEquals("ok", watched.status());
        assertEquals(300, watched.movies().get(0).positionSeconds());
        assertEquals(0.5, watched.movies().get(0).progress(), 1e-6);
    }

    @Test
    void anUnknownKeyAnswersWithTheReason() throws Exception {
        CommandRegistry registry = registry(controller());

        var reply = (LocalMovieController.LocalMovieFilesReply) invoke(
                registry, "loadLocalMovieFiles", java.util.Map.of("key", "file:/nowhere.mp4"));

        assertEquals("error", reply.status());
        assertEquals("movie: That movie is not in My Movies.", reply.error());
        assertEquals(java.util.List.of(), reply.files());
    }

    @Test
    void theSeriesCommandsIndexTheRailAndToggleBackToAFilm() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("Andor"));
        Path two = folder.resolve("Episode 2.mp4");
        Path ten = folder.resolve("Episode 10.mp4");
        Files.write(two, "video".getBytes(StandardCharsets.UTF_8));
        Files.write(ten, "video".getBytes(StandardCharsets.UTF_8));

        CommandRegistry registry = registry(controller());
        var added = (LocalMovieController.LocalMoviesReply) invoke(
                registry, "addLocalMovieFolder",
                java.util.Map.of("path", folder.toString(), "kind", "series"));
        assertEquals("ok", added.status());
        String key = added.movies().get(0).key();
        assertEquals("series", added.movies().get(0).kind());
        assertEquals(two.toString(), added.movies().get(0).file(),
                "a series opens its naturally first episode");

        var listed = (LocalMovieController.LocalMovieEpisodesReply) invoke(
                registry, "loadLocalMovieEpisodes", java.util.Map.of("key", key));
        assertEquals("ok", listed.status());
        assertEquals(java.util.List.of(two.toString(), ten.toString()),
                listed.episodes().stream().map(episode -> episode.path()).toList());
        assertEquals(1, listed.episodes().get(0).ordinal());
        assertTrue(listed.episodes().get(0).selected());

        var selected = (LocalMovieController.LocalMovieEpisodesReply) invoke(
                registry, "selectLocalMovieEpisode",
                java.util.Map.of("key", key, "path", ten.toString()));
        assertEquals("ok", selected.status());
        assertEquals(ten.toString(), selected.movies().get(0).file());
        assertTrue(selected.episodes().get(1).selected());

        var watched = (LocalMovieController.LocalMovieEpisodesReply) invoke(
                registry, "saveLocalMovieEpisodeProgress",
                java.util.Map.of("key", key, "path", ten.toString(),
                        "position", 60, "duration", 120));
        assertEquals("ok", watched.status());
        assertEquals(0.5, watched.episodes().get(1).progress(), 1e-6);
        assertEquals(60, watched.movies().get(0).positionSeconds());

        var reordered = (LocalMovieController.LocalMovieEpisodesReply) invoke(
                registry, "reorderLocalMovieEpisodes",
                java.util.Map.of("key", key,
                        "paths", java.util.List.of(ten.toString(), two.toString())));
        assertEquals("ok", reordered.status());
        assertEquals(java.util.List.of(ten.toString(), two.toString()),
                reordered.episodes().stream().map(episode -> episode.path()).toList());
        assertEquals(1, reordered.episodes().get(0).ordinal());
        assertEquals(2, reordered.episodes().get(1).ordinal());
        assertEquals(0.5, reordered.episodes().get(0).progress(), 1e-6);
        assertTrue(reordered.episodes().get(0).selected());

        var removedEpisode = (LocalMovieController.LocalMovieEpisodesReply) invoke(
                registry, "removeLocalMovieEpisode",
                java.util.Map.of("key", key, "path", two.toString()));
        assertEquals("ok", removedEpisode.status());
        assertEquals(java.util.List.of(ten.toString()),
                removedEpisode.episodes().stream().map(episode -> episode.path()).toList());
        assertEquals(ten.toString(), removedEpisode.movies().get(0).file(),
                "removing another episode keeps the selected one playing");

        var dropped = (LocalMovieController.LocalMovieDropReply) invoke(
                registry, "resolveLocalMovieDrop",
                java.util.Map.of("key", key, "name", "Episode 2.mp4"));
        assertEquals("ok", dropped.status());
        assertEquals(two.toString(), dropped.path(),
                "a bare dropped name resolves inside the series folder");

        var movie = (LocalMovieController.LocalMovieEpisodesReply) invoke(
                registry, "setLocalMovieKind",
                java.util.Map.of("key", key, "kind", "movie", "path", ten.toString()));
        assertEquals("ok", movie.status());
        assertEquals("movie", movie.movies().get(0).kind());
        assertEquals(ten.toString(), movie.movies().get(0).file(),
                "the chosen episode stays as the film's video");
    }

    @Test
    void aMovieRefusesDroppedEpisodesUntilItBecomesASeries() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("Film"));
        Path first = folder.resolve("a.mp4");
        Files.write(first, "video".getBytes(StandardCharsets.UTF_8));

        CommandRegistry registry = registry(controller());
        var added = (LocalMovieController.LocalMoviesReply) invoke(
                registry, "addLocalMovieFolder", java.util.Map.of("path", folder.toString()));
        String key = added.movies().get(0).key();
        assertEquals("movie", added.movies().get(0).kind());

        var refused = (LocalMovieController.LocalMovieEpisodesReply) invoke(
                registry, "addLocalMovieEpisodes",
                java.util.Map.of("key", key, "paths", java.util.List.of(first.toString())));
        assertEquals("error", refused.status());
        assertEquals("movie: Switch this movie to a TV series first.", refused.error());

        var series = (LocalMovieController.LocalMovieEpisodesReply) invoke(
                registry, "setLocalMovieKind",
                java.util.Map.of("key", key, "kind", "series", "path", ""));
        assertEquals("ok", series.status());
        assertEquals("series", series.movies().get(0).kind());
        assertEquals(first.toString(), series.episodes().get(0).path());
    }

    @Test
    void removingARowLeavesTheVideoOnDisk() throws Exception {
        Path file = temp.resolve("keep.mp4");
        Files.write(file, "video".getBytes(StandardCharsets.UTF_8));

        CommandRegistry registry = registry(controller());
        var added = (LocalMovieController.LocalMoviesReply) invoke(
                registry, "addLocalMovieFile", java.util.Map.of("path", file.toString()));
        String key = added.movies().get(0).key();

        var removed = (LocalMovieController.LocalMoviesReply) invoke(
                registry, "removeLocalMovie", java.util.Map.of("key", key));

        assertEquals("ok", removed.status());
        assertEquals(java.util.List.of(), removed.movies());
        assertTrue(Files.isRegularFile(file), "removing a row never touches the file");
    }

    // -------------------------------------------------------------- posters

    /** Captures the events the drain emits instead of talking to a webview. */
    static class TestEventEmitter extends build.krema.core.event.EventEmitter {
        final java.util.List<build.krema.core.event.KremaEvent> emitted =
                new java.util.ArrayList<>();

        TestEventEmitter() {
            super(null);
        }

        @Override
        public void emit(String name, Object payload) {
            emitted.add(new build.krema.core.event.KremaEvent(name, payload));
        }
    }

    @Test
    void thePosterDrainStreamsOneCachedImagePerRow() throws Exception {
        Path file = temp.resolve("shelf-film.webm");
        Files.write(file, "video".getBytes(StandardCharsets.UTF_8));

        database = Database.open(temp.resolve("posters.db"));
        service = new LocalMovieService(database);
        var tmdb = new vangogh.movie.TmdbMovieService(new vangogh.net.TmdbClient("test-key") {
            @Override
            public io.vavr.control.Try<vangogh.net.ApiResponse> searchMulti(String query) {
                return io.vavr.control.Try.success(new vangogh.net.ApiResponse(200, """
                    {"page":1,"results":[
                      {"id":42,"media_type":"movie","title":"Film","poster_path":"/poster.jpg"}
                    ]}
                    """, null));
            }

            @Override
            public io.vavr.control.Option<String> loadPosterDataUri(String posterUrl) {
                return io.vavr.control.Option.some("data:image/jpeg;base64,cG9zdGVy");
            }
        });
        Path posterDir = temp.resolve("my-movie-posters");
        var controller = new LocalMovieController(service,
                new vangogh.localmovies.LocalMoviePosters(database, tmdb, posterDir));
        TestEventEmitter events = new TestEventEmitter();
        controller.setEventEmitter(events);

        String key = controller.addLocalMovieFile(file.toString())
                .movies().get(0).key();

        assertEquals(1, controller.refreshLocalMoviePosters(), "one row, one lookup");
        int outstanding = controller.pollLocalMoviePosters();
        for (int i = 0; i < 300 && outstanding >= 0; i++) {
            Thread.sleep(10);
            outstanding = controller.pollLocalMoviePosters();
        }
        assertEquals(-1, outstanding, "the drain finishes");

        assertEquals(1, events.emitted.size());
        var event = events.emitted.get(0);
        assertEquals("localMoviePoster", event.name());
        @SuppressWarnings("unchecked")
        java.util.Map<String, Object> payload = (java.util.Map<String, Object>) event.payload();
        assertEquals(key, payload.get("id"));
        assertEquals("data:image/jpeg;base64,cG9zdGVy", payload.get("dataUri"));

        // The lookup wrote the URL row and saved the image before the drain
        // finished: a re-open reads the file instead of searching TMDB again.
        assertTrue(new vangogh.storage.LocalMoviePosterRepository(database)
                .byKey(new vangogh.storage.UserRepository(database).local().get().id(), key)
                .get().isDefined());
        try (var saved = Files.list(posterDir)) {
            assertEquals(1, saved.count(), "the poster image is saved under ~/.van-gogh");
        }
    }

    @Test
    void anEmptyShelfHasNoPosterStream() {
        LocalMovieController empty = controller();

        assertEquals(-1, empty.refreshLocalMoviePosters());
        assertEquals(-1, empty.pollLocalMoviePosters());
    }
}
