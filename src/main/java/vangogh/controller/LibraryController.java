package vangogh.controller;

import build.krema.core.KremaCommand;
import build.krema.core.event.EventEmitter;
import io.vavr.control.Option;
import vangogh.library.DefaultLibraryArtFetcher;
import vangogh.library.LibraryArtFetcher;
import vangogh.library.LibraryItem;
import vangogh.library.LibraryReply;
import vangogh.library.LibraryStore;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * My Lists IPC. Reads and writes are small local SQLite operations, so every
 * command is synchronous on the UI thread — the Windows Krema constraint. Only
 * artwork is asynchronous: a load or a save starts the prefetch on the IO pool
 * and the page drains it through {@link #pollLibraryArt()}, exactly like the
 * browse poster streams.
 *
 * <p>The page keys rows by {@code form:id}; the same key is the store's primary
 * key, so two forms can share a source id without colliding.
 */
public class LibraryController {

    private static final int IO_THREADS = 4;

    private final LibraryStore store;
    private final LibraryArtFetcher artFetcher;
    private final ExecutorService executor;

    private volatile EventEmitter events;

    private record PendingArt(String key, String dataUri) {}

    private final ConcurrentLinkedQueue<PendingArt> artQueue = new ConcurrentLinkedQueue<>();
    private final AtomicInteger artTotal = new AtomicInteger();
    private final AtomicInteger artDelivered = new AtomicInteger();
    private final AtomicInteger artSkipped = new AtomicInteger();
    private final AtomicInteger artGeneration = new AtomicInteger();

    public LibraryController() {
        this(new LibraryStore(), new DefaultLibraryArtFetcher(),
                Executors.newFixedThreadPool(IO_THREADS));
    }

    /** Package-private seam: tests use a temp database and a stub fetcher. */
    LibraryController(LibraryStore store, LibraryArtFetcher artFetcher, ExecutorService executor) {
        this.store = store;
        this.artFetcher = artFetcher;
        this.executor = executor;
    }

    public void setEventEmitter(EventEmitter events) {
        this.events = events;
    }

    /** The whole library, newest save first. Artwork is a separate stream. */
    @KremaCommand
    public LibraryReply loadLibrary() {
        try {
            return LibraryReply.ok(store.loadAll());
        } catch (RuntimeException e) {
            return LibraryReply.error("Could not load My Lists: " + e.getMessage());
        }
    }

    /**
     * Insert or update one saved item. A single record argument is deserialized
     * from the whole IPC args object (Krema's single-POJO rule), so the page
     * sends the item fields directly.
     */
    @KremaCommand
    public LibraryReply saveLibraryItem(LibraryItem item) {
        if (item == null || item.id().isBlank()) {
            return LibraryReply.error("Cannot save an item without an id.");
        }
        try {
            store.save(item);
            return LibraryReply.ok(store.loadAll());
        } catch (RuntimeException e) {
            return LibraryReply.error("Could not save to My Lists: " + e.getMessage());
        }
    }

    @KremaCommand
    public LibraryReply removeLibraryItem(String key) {
        if (key == null || key.isBlank()) {
            return LibraryReply.error("Cannot remove an item without a key.");
        }
        try {
            store.remove(key);
            return LibraryReply.ok(store.loadAll());
        } catch (RuntimeException e) {
            return LibraryReply.error("Could not remove from My Lists: " + e.getMessage());
        }
    }

    /**
     * Starts a fresh artwork stream for the current library and returns the
     * number of images it will try to fetch (−1 when there is nothing to do).
     * The page calls this when My Lists becomes visible, so a launch never
     * downloads artwork the user has not asked to see.
     */
    @KremaCommand
    public int refreshLibraryArt() {
        try {
            List<LibraryItem> items = store.loadAll();
            int generation = artGeneration.incrementAndGet();
            artQueue.clear();
            artDelivered.set(0);
            artSkipped.set(0);

            List<LibraryItem> posterable = items.stream()
                    .filter(item -> !item.artUrl().isBlank())
                    .toList();
            artTotal.set(posterable.size());

            for (LibraryItem item : posterable) {
                executor.submit(() -> fetchArt(item, generation));
            }
            return posterable.isEmpty() ? -1 : posterable.size();
        } catch (RuntimeException e) {
            return -1;
        }
    }

    /**
     * Artwork drain: emits one {@code libraryArt} event per queued image
     * ({@code {id, dataUri}}, id = {@code form:sourceId}) and returns the
     * outstanding count, or −1 when the stream is complete.
     */
    @KremaCommand
    public int pollLibraryArt() {
        PendingArt pending;
        while ((pending = artQueue.poll()) != null) {
            if (events != null) {
                events.emit("libraryArt",
                        Map.of("id", pending.key(), "dataUri", pending.dataUri()));
            }
            artDelivered.incrementAndGet();
        }
        int outstanding = artTotal.get() - artDelivered.get() - artSkipped.get();
        if (artQueue.isEmpty() && outstanding <= 0) {
            return -1;
        }
        return Math.max(outstanding, 0);
    }

    // -------------------------------------------------------------- artwork

    /**
     * A generation guards the stream: an older prefetch (started by a previous
     * refresh) must not land in the new one. The services' image caches make a
     * re-fetch of the same URLs cheap.
     */
    private void fetchArt(LibraryItem item, int generation) {
        Option<String> uri = artFetcher.fetch(item.form(), item.artUrl());
        if (artGeneration.get() != generation) {
            return;
        }
        if (uri.isDefined()) {
            artQueue.offer(new PendingArt(item.key(), uri.get()));
        } else {
            artSkipped.incrementAndGet();
        }
    }
}
