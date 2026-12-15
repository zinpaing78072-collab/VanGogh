package vangogh.controller;

import build.krema.core.KremaCommand;
import vangogh.error.FetchError;
import vangogh.localmusic.LocalMusicService;
import vangogh.localmusic.LocalSongTagsBatch;
import vangogh.storage.model.LocalSong;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * My Music's local-file IPC surface.
 *
 * <p>Reads and small writes are synchronous SQLite calls on the UI thread (the
 * Windows Krema constraint). Only a folder scan is asynchronous: the request
 * returns a generation and the page drains {@code pollLocalMusicScan} until the
 * walk finishes. Files chosen in the native picker are indexed in place by
 * {@code addLocalMusicFiles}; nothing is copied.
 */
public class LocalMusicController {

    private final LocalMusicService local;
    private final ExecutorService executor = Executors.newSingleThreadExecutor(task -> {
        Thread thread = new Thread(task, "local-music-scan");
        thread.setDaemon(true);
        return thread;
    });

    private final LatestResult<ScanOutcome> scanResult = new LatestResult<>();
    private final AtomicInteger scanGeneration = new AtomicInteger();

    private record ScanOutcome(String folder, int scanned, int added, String error) {}

    public LocalMusicController(LocalMusicService local) {
        this.local = local;
    }

    /** Every indexed row (path plus cached tags) and the media-server prefix. */
    @KremaCommand
    public LocalMusicReply loadLocalMusic() {
        return local.list().fold(LocalMusicController::errorReply, rows ->
                new LocalMusicReply("ok", null, local.baseUrl(), rows.toJavaList()));
    }

    /** Starts a recursive scan; returns the generation to poll. */
    @KremaCommand
    public int requestLocalMusicScan(String path) {
        int generation = scanGeneration.incrementAndGet();
        scanResult.clear();
        executor.submit(() -> {
            ScanOutcome outcome = local.scan(path).fold(
                    error -> new ScanOutcome(path == null ? "" : path, 0, 0,
                            FetchError.uiMessage(error)),
                    summary -> new ScanOutcome(
                            summary.folder(), summary.scanned(), summary.added(), null));
            scanResult.park(generation, outcome);
        });
        return generation;
    }

    /** Drains the scan slot; "pending" means the walk is still running. */
    @KremaCommand
    public LocalScanReply pollLocalMusicScan(int generation) {
        return scanResult.take(generation)
                .map(outcome -> new LocalScanReply(generation,
                        outcome.error() == null ? "done" : "error",
                        outcome.error(), outcome.folder(), outcome.scanned(), outcome.added()))
                .getOrElse(() -> new LocalScanReply(
                        generation, "pending", null, "", 0, 0));
    }

    @KremaCommand
    public LocalMusicReply removeLocalSong(String uri) {
        return local.remove(uri).fold(LocalMusicController::fromError, removed -> reload());
    }

    /**
     * Saves the tags the page just read. The page batches a whole hydrate pass
     * into one call, so a large import is one SQLite transaction rather than a
     * command per track.
     */
    @KremaCommand
    public LocalTagsReply saveLocalSongTags(LocalSongTagsBatch batch) {
        return local.saveTags(batch.tags()).fold(
                error -> new LocalTagsReply("error", FetchError.uiMessage(error), 0),
                saved -> new LocalTagsReply("ok", null, saved));
    }

    @KremaCommand
    public LocalMusicReply clearLocalMusic() {
        return local.clear().fold(LocalMusicController::fromError, removed -> reload());
    }

    /**
     * Indexes files picked in the native dialog in place, then returns the
     * reloaded library. The page hands over absolute paths, never file bytes,
     * so the original file is what the media server streams.
     */
    @KremaCommand
    public LocalMusicReply addLocalMusicFiles(java.util.List<String> paths) {
        return local.addFiles(paths).fold(
                LocalMusicController::fromError, summary -> reload());
    }

    private LocalMusicReply reload() {
        return local.list().fold(LocalMusicController::errorReply, rows ->
                new LocalMusicReply("ok", null, local.baseUrl(), rows.toJavaList()));
    }

    private static LocalMusicReply errorReply(FetchError error) {
        return fromError(error);
    }

    private static LocalMusicReply fromError(FetchError error) {
        return new LocalMusicReply("error", FetchError.uiMessage(error), "", java.util.List.of());
    }

    public record LocalMusicReply(
            String status, String error, String baseUrl, java.util.List<LocalSong> songs) {}

    public record LocalTagsReply(String status, String error, int saved) {}

    public record LocalScanReply(
            int generation, String status, String error,
            String folder, int scanned, int added) {}
}
