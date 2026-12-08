package vangogh.controller;

import build.krema.core.KremaCommand;
import build.krema.core.event.EventEmitter;
import io.vavr.control.Option;
import vangogh.error.FetchError;
import vangogh.library.CollectionDraft;
import vangogh.library.DefaultLibraryArtFetcher;
import vangogh.library.LibraryArtFetcher;
import vangogh.library.LibraryItem;
import vangogh.library.LibraryReply;
import vangogh.library.LibraryService;
import vangogh.library.PosterCodec;
import vangogh.storage.model.Poster;

import java.time.Instant;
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
 * <p>The page keys rows by {@code form:id}; the service maps that key onto the
 * shared {@code item}/{@code saved} tables.
 */
public class LibraryController {

    private static final int IO_THREADS = 4;

    private final LibraryService library;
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
        this(new LibraryService());
    }

    /** Shares the app's already-open library (and its SQLite connection). */
    public LibraryController(LibraryService library) {
        this(library, new DefaultLibraryArtFetcher(),
                Executors.newFixedThreadPool(IO_THREADS));
    }

    /** Package-private seam: tests use a temp database and a stub fetcher. */
    LibraryController(LibraryService library, LibraryArtFetcher artFetcher, ExecutorService executor) {
        this.library = library;
        this.artFetcher = artFetcher;
        this.executor = executor;
    }

    public void setEventEmitter(EventEmitter events) {
        this.events = events;
    }

    /** The whole library plus its shelves. Artwork is a separate stream. */
    @KremaCommand
    public LibraryReply loadLibrary() {
        return reply();
    }

    /**
     * Insert or update one saved item. A single record argument is deserialized
     * from the whole IPC args object (Krema's single-POJO rule), so the page
     * sends the item fields directly.
     */
    @KremaCommand
    public LibraryReply saveLibraryItem(LibraryItem item) {
        return library.save(item)
                .flatMap(ok -> library.snapshot())
                .fold(LibraryController::error, LibraryReply::ok);
    }

    @KremaCommand
    public LibraryReply removeLibraryItem(String key) {
        return library.remove(key)
                .flatMap(ok -> library.snapshot())
                .fold(LibraryController::error, LibraryReply::ok);
    }

    // ------------------------------------------------------------ collections

    /** Creates (blank id) or updates one collection; the reply carries the page. */
    @KremaCommand
    public LibraryReply saveCollection(CollectionDraft draft) {
        return library.saveCollection(draft, Instant.now().getEpochSecond())
                .flatMap(ok -> library.snapshot())
                .fold(LibraryController::error, LibraryReply::ok);
    }

    /** Deletes the shelf; its members stay saved and become unfiled. */
    @KremaCommand
    public LibraryReply deleteCollection(long id) {
        return library.deleteCollection(id)
                .flatMap(ok -> library.snapshot())
                .fold(LibraryController::error, LibraryReply::ok);
    }

    /** Files one saved item into a collection, or takes it out again. */
    @KremaCommand
    public LibraryReply setCollectionMember(long collectionId, String key, boolean member) {
        return library.setCollectionMember(collectionId, key, member,
                        Instant.now().getEpochSecond())
                .flatMap(ok -> library.snapshot())
                .fold(LibraryController::error, LibraryReply::ok);
    }

    private LibraryReply reply() {
        return library.snapshot().fold(LibraryController::error, LibraryReply::ok);
    }

    /**
     * Starts a fresh artwork stream for the current library and returns the
     * number of images it will try to fetch (−1 when there is nothing to do).
     * The page calls this when My Lists becomes visible, so a launch never
     * downloads artwork the user has not asked to see.
     */
    @KremaCommand
    public int refreshLibraryArt() {
        Option<java.util.List<LibraryItem>> loaded = library.load().toOption();
        if (loaded.isEmpty()) {
            return -1;
        }
        List<LibraryItem> items = loaded.get();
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

    private static LibraryReply error(FetchError error) {
        return LibraryReply.error(FetchError.uiMessage(error));
    }

    // -------------------------------------------------------------- artwork
    /**
     * A generation guards the stream: an older prefetch (started by a previous
     * refresh) must not land in the new one.
     *
     * <p>The database is the first stop: a poster cached by an earlier open is
     * served without touching the network. On a miss the fetched image is
     * written before its event is queued, so a completed drain also means the
     * cache write landed.
     */
    private void fetchArt(LibraryItem item, int generation) {
        Option<Poster> cached = library.poster(item.form(), item.id())
                .getOrElse(Option.none());
        if (cached.isDefined()) {
            offer(item, PosterCodec.dataUri(cached.get()), generation);
            return;
        }

        Option<String> uri = artFetcher.fetch(item.form(), item.artUrl());
        if (artGeneration.get() != generation) {
            return;
        }
        if (uri.isEmpty()) {
            artSkipped.incrementAndGet();
            return;
        }

        PosterCodec.decode(uri.get()).peek(poster ->
                library.cachePoster(item.form(), item.id(), poster.bytes(), poster.mime()));
        offer(item, uri.get(), generation);
    }

    private void offer(LibraryItem item, String dataUri, int generation) {
        if (artGeneration.get() != generation) {
            return;
        }
        artQueue.offer(new PendingArt(item.key(), dataUri));
    }
}
