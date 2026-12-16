package vangogh.storage;

import io.vavr.collection.List;
import io.vavr.control.Either;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.error.FetchError;
import vangogh.storage.model.LocalSong;
import vangogh.storage.model.LocalSongTags;

import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;

/**
 * {@code local_song} is normalized: repeated tag values live once per user in
 * the lookup tables and each song references them by foreign key.
 */
class LocalSongRepositoryTest {

    @TempDir
    Path temp;

    private Database database;
    private LocalSongRepository songs;
    private long userId;

    @BeforeEach
    void setUp() {
        database = Database.open(temp.resolve("songs.db"));
        songs = new LocalSongRepository(database);
        userId = new UserRepository(database).local().get().id();
    }

    @AfterEach
    void tearDown() {
        database.close();
    }

    @Test
    void songsWithTheSameTagsShareOneLookupRowPerValue() {
        List<String> uris = List.of("/music/rock/one.mp3", "/music/rock/two.mp3");
        add(uris);

        Either<FetchError, Integer> saved = songs.saveTags(userId, List.of(
                new LocalSongTags(uris.get(0), "One", "The Artist", "The Album",
                        "The Artist", "Rock", 1999, 180_000, 1),
                new LocalSongTags(uris.get(1), "Two", "The Artist", "The Album",
                        "The Artist", "Rock", 1999, 200_000, 2)), 50L);

        assertTrue(saved.isRight(), () -> "save failed: " + saved);
        assertEquals(2, saved.get().intValue());
        assertEquals(2, count("local_song"), "the files stay two rows");
        assertEquals(1, count("local_artist"), "one artist row, shared by both songs");
        assertEquals(1, count("local_album"), "one album row, shared by both songs");
        assertEquals(1, count("local_genre"));
        assertEquals(1, count("local_folder"));

        List<LocalSong> rows = list();
        assertEquals(uris, rows.map(LocalSong::uri));
        for (LocalSong row : rows) {
            assertEquals("The Artist", row.artist());
            assertEquals("The Album", row.album());
            assertEquals("The Artist", row.albumArtist());
            assertEquals("Rock", row.genre());
            assertEquals(1999, row.year());
            assertEquals(folder("/music/rock"), row.folder());
            assertEquals(50L, row.tagsReadAt());
        }
        assertEquals("One", rows.get(0).title());
        assertEquals("Two", rows.get(1).title());
    }

    @Test
    void distinctValuesGetSeparateRowsAndAlbumArtistAndYearArePartOfTheAlbum() {
        List<String> uris = List.of(
                "/music/rock/one.mp3", "/music/rock/two.mp3", "/music/jazz/three.mp3");
        add(uris);

        Either<FetchError, Integer> saved = songs.saveTags(userId, List.of(
                new LocalSongTags(uris.get(0), "One", "Artist A", "Shared Title",
                        "Album Artist", "Rock", 1999, 1000, 1),
                new LocalSongTags(uris.get(1), "Two", "Artist A", "Shared Title",
                        "Album Artist", "Rock", 2000, 2000, 2),
                new LocalSongTags(uris.get(2), "Three", "Artist B", "Shared Title",
                        "Artist B", "Jazz", 1999, 3000, 3)), 75L);

        assertTrue(saved.isRight(), () -> "save failed: " + saved);
        assertEquals(3, count("local_artist"), "Artist A, Artist B and Album Artist");
        assertEquals(3, count("local_album"),
                "the year and album artist distinguish the albums with the same title");
        assertEquals(2, count("local_genre"));
        assertEquals(2, count("local_folder"));

        LocalSong second = row(uris.get(1));
        assertEquals("Album Artist", second.albumArtist());
        assertEquals(2000, second.year());
        LocalSong third = row(uris.get(2));
        assertEquals("Artist B", third.albumArtist());
        assertEquals("Jazz", third.genre());
        assertEquals(folder("/music/jazz"), third.folder());
    }

    @Test
    void savingTagsAgainReusesTheLookupRowsAndUpdatesTheSong() {
        String uri = "/music/rock/one.mp3";
        add(List.of(uri));
        songs.saveTags(userId, List.of(new LocalSongTags(uri, "One", "Artist", "Album",
                "Artist", "Rock", 1999, 1000, 1)), 50L);
        songs.saveTags(userId, List.of(new LocalSongTags(uri, "One Reloaded", "Artist",
                "Album", "Artist", "Rock", 1999, 1200, 1)), 100L);

        assertEquals(1, count("local_artist"));
        assertEquals(1, count("local_album"));
        assertEquals(1, count("local_genre"));
        assertEquals(1, count("local_folder"));
        LocalSong row = row(uri);
        assertEquals("One Reloaded", row.title());
        assertEquals(1200, row.durationMs());
        assertEquals(100L, row.tagsReadAt());

        songs.saveTags(userId, List.of(new LocalSongTags(uri, "One Reloaded", "Artist",
                "Second Album", "Artist", "Jazz", 2001, 1200, 1)), 200L);
        assertEquals(2, count("local_album"));
        assertEquals(2, count("local_genre"));
        assertEquals(1, count("local_artist"), "the shared artist row is reused");
        assertEquals("Second Album", row(uri).album());
        assertEquals("Jazz", row(uri).genre());
        assertEquals(2001, row(uri).year());
    }

    @Test
    void anUnreadSongHasNoTagFieldsAndNoLookupRows() {
        String uri = "/music/raw/track.mp3";
        add(List.of(uri));

        LocalSong row = row(uri);
        assertNull(row.title());
        assertNull(row.artist());
        assertNull(row.album());
        assertNull(row.albumArtist());
        assertNull(row.genre());
        assertNull(row.folder());
        assertEquals(0, row.year());
        assertEquals(0L, row.tagsReadAt());
        assertEquals(0, count("local_artist"));
        assertEquals(0, count("local_album"));
        assertEquals(0, count("local_genre"));
        assertEquals(0, count("local_folder"));
    }

    @Test
    void legacyTextColumnsAreGoneFromLocalSong() {
        java.util.List<String> columns = database.read(context -> context
                .fetch("pragma table_info(local_song)")
                .getValues("name", String.class));

        assertFalse(columns.contains("artist"));
        assertFalse(columns.contains("album"));
        assertFalse(columns.contains("album_artist"));
        assertFalse(columns.contains("genre"));
        assertFalse(columns.contains("year"));
        assertFalse(columns.contains("folder"));
        assertTrue(columns.containsAll(java.util.List.of(
                "title", "artist_id", "album_id", "genre_id", "folder_id",
                "duration_ms", "track_no", "tags_read_at")));
    }

    private void add(List<String> uris) {
        Either<FetchError, Integer> added = songs.addAll(userId, uris);
        assertTrue(added.isRight(), () -> "add failed: " + added);
    }

    private static String folder(String path) {
        return Path.of(path).toAbsolutePath().normalize().toString();
    }

    private List<LocalSong> list() {
        Either<FetchError, List<LocalSong>> rows = songs.list(userId);
        assertTrue(rows.isRight(), () -> "list failed: " + rows);
        return rows.get();
    }

    private LocalSong row(String uri) {
        return list().find(row -> row.uri().equals(uri))
                .getOrElseThrow(() -> new AssertionError("missing row " + uri));
    }

    private int count(String table) {
        return database.read(context -> context
                .fetchOne("select count(*) from " + table)
                .get(0, Integer.class));
    }
}
