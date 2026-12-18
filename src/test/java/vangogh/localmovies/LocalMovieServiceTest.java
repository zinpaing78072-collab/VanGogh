package vangogh.localmovies;

import io.vavr.collection.List;
import io.vavr.control.Either;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.storage.Database;
import vangogh.storage.UserRepository;
import vangogh.storage.model.LocalMovie;
import vangogh.storage.model.LocalMovieDraft;
import vangogh.storage.model.LocalMovieEpisode;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;
import static vangogh.db.Tables.LOCAL_MOVIE;

/**
 * The index/player-server seam: a real folder becomes a local_movie row, and
 * the loopback server serves that row with the byte ranges a video element
 * needs to seek.
 */
class LocalMovieServiceTest {

    @TempDir
    Path temp;

    private Database database;
    private LocalMovieService movies;

    private LocalMovieService open() {
        database = Database.open(temp.resolve("library.db"));
        movies = new LocalMovieService(database);
        return movies;
    }

    @AfterEach
    void close() {
        if (movies != null) movies.close();
        if (database != null) database.close();
    }

    @Test
    void aFolderImportPicksTheFilmAndServesItWithRanges() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("Ran (2010)"));
        Path film = folder.resolve("Ran.mkv");
        byte[] bytes = "matroska-demo-film".getBytes(StandardCharsets.UTF_8);
        Files.write(film, bytes);
        Path extras = Files.createDirectories(folder.resolve("extras"));
        Files.writeString(extras.resolve("trailer.mp4"), "not the film");
        Files.writeString(folder.resolve("poster.jpg"), "not a video");

        LocalMovieService service = open();
        Either<?, List<LocalMovie.View>> added = service.addFolder(folder.toString());
        assertTrue(added.isRight(), () -> "folder import failed: " + added);
        assertEquals(1, added.get().size());
        LocalMovie.View row = added.get().get(0);
        assertEquals("Ran", row.title(), "the folder name is prettified");
        assertEquals(folder.toString(), row.folder());
        assertEquals(film.toString(), row.file(), "the shallowest video is selected");
        assertEquals("ready", row.state());

        long userId = new UserRepository(database).local().get().id();
        Integer indexedUserId = database.read(context -> context.select(LOCAL_MOVIE.USER_ID)
                .from(LOCAL_MOVIE)
                .fetchOne(LOCAL_MOVIE.USER_ID));
        assertEquals((int) userId, indexedUserId, "rows belong to the current user");

        String baseUrl = service.baseUrl();
        assertFalse(baseUrl.isBlank(), "the player server should have started");
        URI url = URI.create(baseUrl + "&path="
                + URLEncoder.encode(film.toString(), StandardCharsets.UTF_8));
        HttpRequest request = HttpRequest.newBuilder(url)
                .header("Range", "bytes=0-3")
                .GET()
                .build();
        HttpResponse<byte[]> response = HttpClient.newHttpClient()
                .send(request, HttpResponse.BodyHandlers.ofByteArray());

        assertEquals(206, response.statusCode());
        assertArrayEquals("matr".getBytes(StandardCharsets.UTF_8), response.body());
        assertEquals("bytes 0-3/" + bytes.length,
                response.headers().firstValue("Content-Range").orElse(""));
        assertEquals("video/x-matroska",
                response.headers().firstValue("Content-Type").orElse(""));
    }

    @Test
    void aCatalogueFilmStartsUnlinkedAndLinksLater() throws Exception {
        LocalMovieService service = open();
        Either<?, List<LocalMovie.View>> added =
                service.add(new LocalMovieDraft("tmdb:27205", "Inception"));
        assertTrue(added.isRight(), () -> "catalogue add failed: " + added);
        assertEquals(1, added.get().size());
        LocalMovie.View row = added.get().get(0);
        assertEquals("tmdb:27205", row.key());
        assertEquals("Inception", row.title());
        assertNull(row.folder(), "a catalogue row has no folder yet");
        assertNull(row.file(), "a catalogue row has no video yet");
        assertEquals(LocalMovie.MOVIE, row.kind());
        assertEquals("unlinked", row.state());

        Either<?, List<LocalMovie.View>> again =
                service.add(new LocalMovieDraft("tmdb:27205", "Inception"));
        assertTrue(again.isRight());
        assertEquals(1, again.get().size(), "the same film is not added twice");

        Path folder = Files.createDirectories(temp.resolve("Inception (2010)"));
        Path film = folder.resolve("inception.mkv");
        Files.write(film, "video".getBytes(StandardCharsets.UTF_8));
        Either<?, List<LocalMovie.View>> linked =
                service.link("tmdb:27205", folder.toString(), LocalMovie.MOVIE);
        assertTrue(linked.isRight(), () -> "link failed: " + linked);
        LocalMovie.View ready = linked.get().get(0);
        assertEquals("ready", ready.state());
        assertEquals(folder.toString(), ready.folder());
        assertEquals(film.toString(), ready.file());
    }

    @Test
    void theServerRefusesAnUnknownTokenOrAnUnindexedPath() throws Exception {
        Path indexed = Files.createDirectories(temp.resolve("indexed"));
        Path film = indexed.resolve("film.mp4");
        Files.write(film, "video".getBytes(StandardCharsets.UTF_8));
        Path outside = temp.resolve("outside.mp4");
        Files.write(outside, "video".getBytes(StandardCharsets.UTF_8));

        LocalMovieService service = open();
        assertTrue(service.addFile(film.toString()).isRight());
        String baseUrl = service.baseUrl();

        HttpResponse<byte[]> noToken = HttpClient.newHttpClient().send(
                HttpRequest.newBuilder(URI.create(baseUrl.split("\\?")[0]
                                + "?path=" + URLEncoder.encode(film.toString(), StandardCharsets.UTF_8)))
                        .GET()
                        .build(),
                HttpResponse.BodyHandlers.ofByteArray());
        assertEquals(403, noToken.statusCode());

        HttpResponse<byte[]> unindexed = HttpClient.newHttpClient().send(
                HttpRequest.newBuilder(URI.create(baseUrl + "&path="
                                + URLEncoder.encode(outside.toString(), StandardCharsets.UTF_8)))
                        .GET()
                        .build(),
                HttpResponse.BodyHandlers.ofByteArray());
        assertEquals(404, unindexed.statusCode());
    }

    @Test
    void progressRoundTripsAndClampsToTheDuration() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("film"));
        Path file = folder.resolve("feature.mp4");
        Files.write(file, "video".getBytes(StandardCharsets.UTF_8));

        LocalMovieService service = open();
        String key = "file:" + file.toString();
        assertTrue(service.addFile(file.toString()).isRight());

        Either<?, List<LocalMovie.View>> halfway = service.saveProgress(key, 61, 120);
        assertTrue(halfway.isRight(), () -> "progress failed: " + halfway);
        LocalMovie.View watched = halfway.get().get(0);
        assertEquals(61, watched.positionSeconds());
        assertEquals(120, watched.durationSeconds());
        assertEquals(61.0 / 120.0, watched.progress(), 1e-6);
        assertTrue(watched.lastWatchedAt() > 0, "the watch timestamp is stamped");

        LocalMovie.View overrun = service.saveProgress(key, 500, 120).get().get(0);
        assertEquals(120, overrun.positionSeconds(), "the position stops at the end");
        assertEquals(1.0, overrun.progress(), 1e-6);
    }

    @Test
    void aSingleFileRowOnlyOffersItself() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("one"));
        Path picked = folder.resolve("picked.webm");
        Path beside = folder.resolve("beside.webm");
        Files.write(picked, "video".getBytes(StandardCharsets.UTF_8));
        Files.write(beside, "video".getBytes(StandardCharsets.UTF_8));
        Files.writeString(folder.resolve("notes.txt"), "not a video");

        LocalMovieService service = open();
        Either<?, List<LocalMovie.View>> added = service.addFile(picked.toString());
        assertTrue(added.isRight(), () -> "file import failed: " + added);
        assertEquals("picked", added.get().get(0).title());

        Either<?, LocalMovieService.Picker> picker =
                service.files("file:" + picked.toString());
        assertTrue(picker.isRight());
        assertEquals(List.of(picked.toString()),
                picker.get().files().map(LocalMovieFile::path));
        assertTrue(picker.get().files().get(0).custom());
        assertTrue(picker.get().files().get(0).selected());
    }

    @Test
    void theSameFolderAddedTwiceStaysOneRowAndALinkReplacesTheChoice() throws Exception {
        Path first = Files.createDirectories(temp.resolve("first"));
        Path film = first.resolve("a.mp4");
        Files.write(film, "video".getBytes(StandardCharsets.UTF_8));
        Path second = Files.createDirectories(temp.resolve("second"));
        Path other = second.resolve("b.mp4");
        Files.write(other, "video".getBytes(StandardCharsets.UTF_8));

        LocalMovieService service = open();
        assertTrue(service.addFolder(first.toString()).isRight());
        assertTrue(service.addFolder(first.toString()).isRight());
        assertEquals(1, service.list().get().size(), "the folder key is idempotent");

        String key = "folder:" + first.toString();
        Either<?, List<LocalMovie.View>> linked = service.link(key, second.toString());
        assertTrue(linked.isRight(), () -> "link failed: " + linked);
        assertEquals(second.toString(), linked.get().get(0).folder());
        assertEquals(other.toString(), linked.get().get(0).file());

        assertTrue(service.remove(key).isRight());
        assertEquals(List.of(), service.list().get(), "removing drops the row");
        assertTrue(Files.isRegularFile(other), "the video on disk is untouched");
    }

    @Test
    void aSeriesFolderIndexesEpisodesNaturallyAndKeepsPerEpisodeProgress() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("Andor"));
        Path two = folder.resolve("Episode 2.mp4");
        Path ten = folder.resolve("Episode 10.mp4");
        Path three = Files.createDirectories(folder.resolve("S01")).resolve("Episode 3.mp4");
        for (Path file : java.util.List.of(two, ten, three)) {
            Files.write(file, "video".getBytes(StandardCharsets.UTF_8));
        }

        LocalMovieService service = open();
        Either<?, List<LocalMovie.View>> added =
                service.addFolder(folder.toString(), LocalMovie.SERIES);
        assertTrue(added.isRight(), () -> "series import failed: " + added);
        LocalMovie.View row = added.get().get(0);
        assertEquals(LocalMovie.SERIES, row.kind());
        assertEquals(two.toString(), row.file(), "episode 2 opens before episode 10");

        String key = "folder:" + folder;
        LocalMovieService.Series listed = service.episodes(key).get();
        assertEquals(List.of(two.toString(), three.toString(), ten.toString()),
                listed.episodes().map(LocalMovieEpisode.View::path),
                "digits sort as numbers, not as text");
        assertEquals(1, listed.episodes().get(0).ordinal(),
                listed.episodes().map(episode -> episode.ordinal() + ":" + episode.path())
                        .mkString(", "));
        assertTrue(listed.episodes().get(0).selected());
        assertEquals("ready", listed.episodes().get(0).state());

        LocalMovieService.Series switched = service.selectEpisode(key, ten.toString()).get();
        assertEquals(ten.toString(), switched.movies().get(0).file());
        assertTrue(switched.episodes().get(2).selected());

        LocalMovieService.Series watched =
                service.saveEpisodeProgress(key, ten.toString(), 60, 120).get();
        assertEquals(0.5, watched.episodes().get(2).progress(), 1e-6);
        assertEquals(60, watched.movies().get(0).positionSeconds(),
                "the row mirrors the playing episode");
        assertEquals(ten.toString(), watched.movies().get(0).file());

        LocalMovieService.Series back = service.selectEpisode(key, two.toString()).get();
        assertEquals(0, back.movies().get(0).positionSeconds(),
                "an unwatched episode clears the row's resume point");
    }

    @Test
    void aFilmTogglesToASeriesAndDroppedEpisodesJoinTheRail() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("Film"));
        Path first = folder.resolve("a.mp4");
        Path second = folder.resolve("b.mp4");
        Files.write(first, "video".getBytes(StandardCharsets.UTF_8));
        Files.write(second, "video".getBytes(StandardCharsets.UTF_8));
        Path outside = Files.createDirectories(temp.resolve("Extras")).resolve("c.mp4");
        Files.write(outside, "video".getBytes(StandardCharsets.UTF_8));

        LocalMovieService service = open();
        assertTrue(service.addFolder(folder.toString(), LocalMovie.MOVIE).isRight());
        String key = "folder:" + folder;

        assertTrue(service.addEpisodes(key, java.util.List.of(outside.toString())).isLeft(),
                "a movie refuses episodes until it is a series");

        LocalMovieService.Series series = service.setKind(key, LocalMovie.SERIES, null).get();
        assertEquals(LocalMovie.SERIES, series.movies().get(0).kind());
        assertEquals(2, series.episodes().size(), "the folder's videos became episodes");

        LocalMovieService.Series grown =
                service.addEpisodes(key, java.util.List.of(outside.toString())).get();
        assertEquals(3, grown.episodes().size(), "a dropped video joins the rail");

        LocalMovieService.Series movie =
                service.setKind(key, LocalMovie.MOVIE, outside.toString()).get();
        assertEquals(LocalMovie.MOVIE, movie.movies().get(0).kind());
        assertEquals(outside.toString(), movie.movies().get(0).file(),
                "the chosen episode becomes the film");

        assertTrue(service.remove(key).isRight());
        assertEquals(List.of(), new vangogh.storage.LocalMovieEpisodeRepository(database)
                .list(new UserRepository(database).local().get().id(), key).get());
    }

    @Test
    void aLateSaveFromThePreviousEpisodeNeverStealsTheRowBack() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("Switch"));
        Path one = folder.resolve("Episode 1.mp4");
        Path two = folder.resolve("Episode 2.mp4");
        Files.write(one, "one".getBytes(StandardCharsets.UTF_8));
        Files.write(two, "two".getBytes(StandardCharsets.UTF_8));

        LocalMovieService service = open();
        assertTrue(service.addFolder(folder.toString(), LocalMovie.SERIES).isRight());
        String key = "folder:" + folder;
        LocalMovieService.Series selected = service.selectEpisode(key, two.toString()).get();
        assertEquals(two.toString(), selected.movies().get(0).file());

        // Switch to Episode 2, then the unmounted Episode 1 player saves its
        // last position: the row must stay on Episode 2 and its progress.
        LocalMovieService.Series late =
                service.saveEpisodeProgress(key, one.toString(), 30, 100).get();
        assertEquals(two.toString(), late.movies().get(0).file(),
                "the row stays on the episode the viewer chose");
        assertEquals(0, late.movies().get(0).positionSeconds(),
                "the old episode's position does not overwrite the row");
        assertEquals(0.3, late.episodes().get(0).progress(), 1e-6,
                "the old episode keeps its own position");
        assertTrue(late.episodes().get(1).selected());

        LocalMovieService.Series current =
                service.saveEpisodeProgress(key, two.toString(), 50, 100).get();
        assertEquals(two.toString(), current.movies().get(0).file());
        assertEquals(50, current.movies().get(0).positionSeconds(),
                "the selected episode still mirrors onto the row");
        assertEquals(0.5, current.episodes().get(1).progress(), 1e-6);
    }

    @Test
    void removingAnEpisodeRenumbersTheRailAndLeavesTheFileOnDisk() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("Remove"));
        Path one = folder.resolve("Episode 1.mp4");
        Path two = folder.resolve("Episode 2.mp4");
        Path three = folder.resolve("Episode 3.mp4");
        for (Path file : java.util.List.of(one, two, three)) {
            Files.write(file, "video".getBytes(StandardCharsets.UTF_8));
        }

        LocalMovieService service = open();
        assertTrue(service.addFolder(folder.toString(), LocalMovie.SERIES).isRight());
        String key = "folder:" + folder;

        LocalMovieService.Series afterTwo = service.removeEpisode(key, two.toString()).get();
        assertEquals(List.of(one.toString(), three.toString()),
                afterTwo.episodes().map(LocalMovieEpisode.View::path));
        assertEquals(1, afterTwo.episodes().get(0).ordinal());
        assertEquals(2, afterTwo.episodes().get(1).ordinal());
        assertEquals(one.toString(), afterTwo.movies().get(0).file());
        assertTrue(Files.isRegularFile(two), "removing an episode never deletes the file");

        // Removing the selected episode moves the row to the one that takes
        // its place (or the first one left).
        assertTrue(service.selectEpisode(key, three.toString()).isRight());
        LocalMovieService.Series afterThree = service.removeEpisode(key, three.toString()).get();
        assertEquals(List.of(one.toString()),
                afterThree.episodes().map(LocalMovieEpisode.View::path));
        assertEquals(one.toString(), afterThree.movies().get(0).file());

        LocalMovieService.Series empty = service.removeEpisode(key, one.toString()).get();
        assertTrue(empty.episodes().isEmpty());
        assertNull(empty.movies().get(0).file(), "no file remains when the rail empties");
        assertEquals("nofile", empty.movies().get(0).state());
        assertTrue(Files.isRegularFile(one), "the last file stays on disk too");

        assertTrue(service.removeEpisode(key, one.toString()).isLeft(),
                "an episode no longer on the rail is refused");
    }

    @Test
    void reorderingEpisodesPersistsTheNewOrderAndKeepsProgress() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("Order"));
        Path one = folder.resolve("Episode 1.mp4");
        Path two = folder.resolve("Episode 2.mp4");
        Path three = folder.resolve("Episode 3.mp4");
        for (Path file : List.of(one, two, three)) {
            Files.write(file, "video".getBytes(StandardCharsets.UTF_8));
        }

        LocalMovieService service = open();
        assertTrue(service.addFolder(folder.toString(), LocalMovie.SERIES).isRight());
        String key = "folder:" + folder;

        // Watch Episode 3, then drag it to the top of the rail.
        assertTrue(service.selectEpisode(key, three.toString()).isRight());
        assertEquals(0.25, service.saveEpisodeProgress(key, three.toString(), 30, 120)
                .get().episodes().get(2).progress(), 1e-6);

        LocalMovieService.Series reordered = service.reorderEpisodes(key,
                java.util.List.of(three.toString(), one.toString(), two.toString())).get();
        assertEquals(List.of(three.toString(), one.toString(), two.toString()),
                reordered.episodes().map(LocalMovieEpisode.View::path));
        assertEquals(List.of(1, 2, 3),
                reordered.episodes().map(LocalMovieEpisode.View::ordinal));
        assertTrue(reordered.episodes().get(0).selected(),
                "the dragged episode stays selected");
        assertEquals(0.25, reordered.episodes().get(0).progress(), 1e-6,
                "reordering never drops an episode's progress");
        assertEquals(three.toString(), reordered.movies().get(0).file(),
                "the row still points at the selected episode");
        assertTrue(Files.isRegularFile(one) && Files.isRegularFile(two)
                && Files.isRegularFile(three), "reordering never touches a file");

        // Adding another episode appends it after the custom order instead of
        // re-sorting the rail naturally.
        Path later = Files.createDirectories(temp.resolve("Later")).resolve("Episode 4.mp4");
        Files.write(later, "video".getBytes(StandardCharsets.UTF_8));
        LocalMovieService.Series grown = service.addEpisodes(key,
                java.util.List.of(later.toString())).get();
        assertEquals(java.util.List.of(three.toString(), one.toString(), two.toString(),
                        later.toString()),
                grown.episodes().map(LocalMovieEpisode.View::path).toJavaList());

        assertTrue(service.reorderEpisodes(key, java.util.List.of(one.toString())).isLeft(),
                "an incomplete order is refused");
        assertTrue(service.reorderEpisodes(key, java.util.List.of(one.toString(),
                one.toString(), two.toString(), three.toString())).isLeft(),
                "duplicates are refused");
        assertTrue(service.reorderEpisodes(key, java.util.List.of(one.toString(),
                two.toString(), one.toString(), later.toString())).isLeft(),
                "unknown paths are refused");
    }

    @Test
    void aLaterAddedEpisodeIsServedAndSelectable() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("Show"));
        Path first = folder.resolve("Episode 1.mp4");
        Files.write(first, "first".getBytes(StandardCharsets.UTF_8));
        Path later = Files.createDirectories(temp.resolve("Later")).resolve("Episode 2.mp4");
        byte[] bytes = "later-episode-bytes".getBytes(StandardCharsets.UTF_8);
        Files.write(later, bytes);

        LocalMovieService service = open();
        assertTrue(service.addFolder(folder.toString(), LocalMovie.SERIES).isRight());
        String key = "folder:" + folder;
        LocalMovieService.Series grown =
                service.addEpisodes(key, java.util.List.of(later.toString())).get();
        assertEquals(2, grown.episodes().size());

        LocalMovieService.Series selected = service.selectEpisode(key, later.toString()).get();
        assertEquals(later.toString(), selected.movies().get(0).file());
        assertEquals("ready", selected.movies().get(0).state());

        URI url = URI.create(service.baseUrl() + "&path="
                + URLEncoder.encode(later.toString(), StandardCharsets.UTF_8));
        HttpResponse<byte[]> response = HttpClient.newHttpClient().send(
                HttpRequest.newBuilder(url).GET().build(),
                HttpResponse.BodyHandlers.ofByteArray());
        assertEquals(200, response.statusCode());
        assertArrayEquals(bytes, response.body());
    }

    @Test
    void aDroppedNameResolvesInsideTheRowsFolder() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("Drops"));
        Path film = folder.resolve("feature.mp4");
        Files.write(film, "video".getBytes(StandardCharsets.UTF_8));

        LocalMovieService service = open();
        assertTrue(service.addFolder(folder.toString(), LocalMovie.SERIES).isRight());
        String key = "folder:" + folder;

        assertEquals(film.toString(),
                service.resolveDrop(key, "feature.mp4").get(),
                "the webview's bare file name becomes a path");
        assertEquals("", service.resolveDrop(key, "missing.mp4").get());
    }

    @Test
    void aMissingFolderRowReportsItsStateAndAnUnplayableFileIsRefused() throws Exception {
        Path gone = Files.createDirectories(temp.resolve("gone"));
        Path file = gone.resolve("film.mp4");
        Files.write(file, "video".getBytes(StandardCharsets.UTF_8));

        LocalMovieService service = open();
        assertTrue(service.addFolder(gone.toString()).isRight());
        Files.deleteIfExists(file);
        assertEquals("nofile", service.list().get().get(0).state(),
                "the folder is there but its video is gone");

        Either<?, List<LocalMovie.View>> refused =
                service.addFile(gone.resolve("poster.jpg").toString());
        assertTrue(refused.isLeft(), "a JPEG is not a movie");
    }
}
