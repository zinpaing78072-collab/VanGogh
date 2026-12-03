package vangogh.localmusic;

import io.vavr.collection.List;
import io.vavr.control.Either;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.storage.Database;
import vangogh.storage.UserRepository;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;
import static vangogh.db.Tables.LOCAL_SONG;

/**
 * The scan/index/media-server seam: a real folder becomes local_song rows, and
 * the loopback server serves those rows with the byte ranges Howler needs.
 */
class LocalMusicServiceTest {

    @TempDir
    Path temp;

    private Database database;
    private LocalMusicService music;

    private LocalMusicService open() {
        database = Database.open(temp.resolve("library.db"));
        music = new LocalMusicService(database);
        return music;
    }

    @AfterEach
    void close() {
        if (music != null) music.close();
        if (database != null) database.close();
    }

    @Test
    void aScanIndexesPlayableFilesAndServesThemWithRanges() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("album"));
        Path song = folder.resolve("track one.mp3");
        byte[] bytes = "ID3demo-audio".getBytes(StandardCharsets.UTF_8);
        Files.write(song, bytes);
        Files.writeString(folder.resolve("cover.jpg"), "not audio");

        LocalMusicService service = open();
        Either<?, LocalMusicService.ScanSummary> scan = service.scan(folder.toString());
        assertTrue(scan.isRight(), () -> "scan failed: " + scan);
        assertEquals(1, scan.get().scanned());
        assertEquals(List.of(song.toString()), service.list().get());

        long userId = new UserRepository(database).local().get().id();
        Integer indexedUserId = database.read(context -> context.select(LOCAL_SONG.USER_ID)
                .from(LOCAL_SONG)
                .fetchOne(LOCAL_SONG.USER_ID));
        assertEquals((int) userId, indexedUserId, "rows belong to the current user");

        String baseUrl = service.baseUrl();
        assertFalse(baseUrl.isBlank(), "the media server should have started");
        URI url = URI.create(baseUrl + "&path="
                + URLEncoder.encode(song.toString(), StandardCharsets.UTF_8));
        HttpRequest request = HttpRequest.newBuilder(url)
                .header("Range", "bytes=0-3")
                .GET()
                .build();
        HttpResponse<byte[]> response = HttpClient.newHttpClient()
                .send(request, HttpResponse.BodyHandlers.ofByteArray());

        assertEquals(206, response.statusCode());
        assertArrayEquals("ID3d".getBytes(StandardCharsets.UTF_8), response.body());
        assertEquals("bytes 0-3/" + bytes.length,
                response.headers().firstValue("Content-Range").orElse(""));
    }

    @Test
    void removeAndClearDropTheRows() throws Exception {
        Path folder = Files.createDirectories(temp.resolve("album"));
        Path song = folder.resolve("track.mp3");
        Files.write(song, "ID3demo-audio".getBytes(StandardCharsets.UTF_8));

        LocalMusicService service = open();
        assertTrue(service.scan(folder.toString()).isRight());
        assertEquals(List.of(song.toString()), service.list().get());

        assertTrue(service.remove(song.toString()).isRight());
        assertEquals(List.of(), service.list().get());
        assertTrue(service.clear().isRight());
        assertEquals(List.of(), service.list().get());
    }
}
