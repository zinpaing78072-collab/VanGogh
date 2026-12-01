package vangogh.cache;

import io.vavr.control.Option;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.movie.Movie;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The snapshot file is disposable data, so every failure mode is a miss rather
 * than an error: no file, unreadable JSON, a version this build does not know,
 * or a file written for another form.
 */
class TrendingCacheTest {

    private static final Movie INCEPTION =
            new Movie(27205, "Inception", 2010, 8.8, "Action", "A dream heist.", "https://img/x.jpg");

    @TempDir
    Path directory;

    @Test
    void roundTripsItemsAndArtwork() {
        TrendingCache cache = TrendingCache.open(directory);
        cache.write("movie", List.of(INCEPTION), Map.of("27205", "data:image/jpeg;base64,AAA"));

        Option<TrendingCache.Snapshot<Movie>> read = cache.read("movie", Movie.class);

        assertTrue(read.isDefined());
        assertEquals(List.of(INCEPTION), read.get().items());
        assertEquals(Map.of("27205", "data:image/jpeg;base64,AAA"), read.get().artwork());
    }

    @Test
    void aMissingFileIsAMiss() {
        assertTrue(TrendingCache.open(directory).read("movie", Movie.class).isEmpty());
    }

    @Test
    void unreadableJsonIsAMiss() throws Exception {
        Files.writeString(directory.resolve("movie.json"), "{not json", StandardCharsets.UTF_8);

        assertTrue(TrendingCache.open(directory).read("movie", Movie.class).isEmpty());
    }

    @Test
    void anUnknownVersionIsAMiss() throws Exception {
        Files.writeString(directory.resolve("movie.json"),
                "{\"version\":999,\"form\":\"movie\",\"savedAt\":0,\"items\":[],\"artwork\":{}}",
                StandardCharsets.UTF_8);

        assertTrue(TrendingCache.open(directory).read("movie", Movie.class).isEmpty());
    }

    @Test
    void aSnapshotWrittenForAnotherFormIsAMiss() {
        TrendingCache cache = TrendingCache.open(directory);
        cache.write("game", List.of(INCEPTION), Map.of());

        assertTrue(cache.read("movie", Movie.class).isEmpty());
    }

    @Test
    void aWriteReplacesThePreviousSnapshotAndLeavesNoTempFile() throws Exception {
        TrendingCache cache = TrendingCache.open(directory);
        cache.write("movie", List.of(INCEPTION), Map.of());
        Movie next = new Movie(1, "Next", 2020, 7.0, "Drama", "", "");
        cache.write("movie", List.of(next), Map.of());

        assertEquals(List.of(next), cache.read("movie", Movie.class).get().items());
        try (Stream<Path> files = Files.list(directory)) {
            assertEquals(1, files.count());
        }
    }

    @Test
    void anEmptyListIsNeverWritten() throws Exception {
        TrendingCache cache = TrendingCache.open(directory);
        cache.write("movie", List.of(), Map.of());

        try (Stream<Path> files = Files.list(directory)) {
            assertEquals(0, files.count());
        }
    }

    @Test
    void aDisabledCacheNeverTouchesTheDisk() throws Exception {
        TrendingCache cache = TrendingCache.disabled();
        cache.write("movie", List.of(INCEPTION), Map.of("27205", "data:image/jpeg;base64,AAA"));

        assertTrue(cache.read("movie", Movie.class).isEmpty());
        try (Stream<Path> files = Files.list(directory)) {
            assertEquals(0, files.count());
        }
    }
}
