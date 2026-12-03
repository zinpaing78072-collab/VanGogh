package vangogh.controller;

import build.krema.core.KremaCommand;
import build.krema.core.event.EventEmitter;
import com.fasterxml.jackson.databind.JsonNode;
import io.vavr.control.Option;
import vangogh.error.FetchError;
import vangogh.home.HomeSet;
import vangogh.home.HomeSetStore;
import vangogh.library.DefaultLibraryArtFetcher;
import vangogh.library.LibraryArtFetcher;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Home IPC: the cached set and its artwork stream.
 *
 * <p>Loading and saving touch one local file, so they are synchronous on the UI
 * thread (the Windows Krema constraint). Artwork is the only asynchronous part:
 * {@link #refreshHomeArt()} arms a queue on the IO pool and the page drains it
 * through {@link #pollHomeArt()}, exactly like the library and browse poster
 * streams.
 *
 * <p>{@code loadHomeSet} is a pure read; it does not arm artwork. The page arms
 * the stream explicitly after painting the rows, so a launch never downloads
 * images it cannot show yet.
 */
public class HomeController {

    private static final int IO_THREADS = 4;

    private final HomeSetStore store;
    private final LibraryArtFetcher artFetcher;
    private final ExecutorService executor;

    private volatile EventEmitter events;

    /** The set the page last loaded; the art stream is armed for this one. */
    private volatile HomeSet loaded;

    private record ArtRef(String key, String form, String url) {}

    private record PendingArt(String key, String dataUri) {}

    private final ConcurrentLinkedQueue<PendingArt> artQueue = new ConcurrentLinkedQueue<>();
    private final AtomicInteger artTotal = new AtomicInteger();
    private final AtomicInteger artDelivered = new AtomicInteger();
    private final AtomicInteger artSkipped = new AtomicInteger();
    private final AtomicInteger artGeneration = new AtomicInteger();

    public record SaveReply(String status, String error) {
        static SaveReply ok() {
            return new SaveReply("ok", null);
        }

        static SaveReply error(String message) {
            return new SaveReply("error", message);
        }
    }

    public HomeController() {
        this(new HomeSetStore(), new DefaultLibraryArtFetcher(),
                Executors.newFixedThreadPool(IO_THREADS));
    }

    /** Package-private seam: tests use a temp file and a stub fetcher. */
    HomeController(HomeSetStore store, LibraryArtFetcher artFetcher, ExecutorService executor) {
        this.store = store;
        this.artFetcher = artFetcher;
        this.executor = executor;
    }

    public void setEventEmitter(EventEmitter events) {
        this.events = events;
    }

    /** The stored set, the shipped sample, or null when neither is readable. */
    @KremaCommand
    public HomeSet loadHomeSet() {
        loaded = store.load().getOrNull();
        return loaded;
    }

    /**
     * Writes a freshly printed set. All-or-nothing: the page only calls this
     * after all four rows resolved, and an invalid shape is refused here.
     */
    @KremaCommand
    public SaveReply saveHomeSet(HomeSet set) {
        return store.save(set).fold(
                error -> SaveReply.error(FetchError.uiMessage(error)),
                saved -> {
                    loaded = saved;
                    return SaveReply.ok();
                });
    }

    /**
     * Arms the artwork queue for the set the page is showing and returns the
     * number of images it will try to fetch (−1 when there is nothing to do).
     */
    @KremaCommand
    public int refreshHomeArt() {
        HomeSet set = loaded;
        if (set == null) {
            set = store.load().getOrNull();
            loaded = set;
        }
        if (set == null) {
            return -1;
        }

        int generation = artGeneration.incrementAndGet();
        artQueue.clear();
        artDelivered.set(0);
        artSkipped.set(0);

        List<ArtRef> refs = collect(set);
        artTotal.set(refs.size());
        for (ArtRef ref : refs) {
            executor.submit(() -> fetchArt(ref, generation));
        }
        return refs.isEmpty() ? -1 : refs.size();
    }

    /**
     * Artwork drain: emits one {@code homeArt} event per queued image
     * ({@code {id, dataUri}}, id = {@code form:sourceId}) and returns the
     * outstanding count, or −1 when the stream is complete.
     */
    @KremaCommand
    public int pollHomeArt() {
        PendingArt pending;
        while ((pending = artQueue.poll()) != null) {
            if (events != null) {
                events.emit("homeArt",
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

    private static List<ArtRef> collect(HomeSet set) {
        List<ArtRef> refs = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (String form : HomeSet.FORMS) {
            JsonNode row = set.rows().path(form);
            if (!row.isArray()) {
                continue;
            }
            for (JsonNode item : row) {
                String id = text(item, "id");
                if (id.isBlank()) {
                    id = text(item, "workKey");
                }
                String url = text(item, "posterUrl");
                if (url.isBlank()) {
                    url = text(item, "coverUrl");
                }
                String key = form + ":" + id;
                if (id.isBlank() || url.isBlank() || !seen.add(key)) {
                    continue;
                }
                refs.add(new ArtRef(key, form, url));
            }
        }
        return refs;
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node.path(field);
        // Cards carry the source id as a number (movie, game) or a string
        // (music, book work key); both make the same drain key.
        return value.isNumber() ? value.asText() : value.isTextual() ? value.asText().trim() : "";
    }

    /**
     * A generation guards the stream: a prefetch armed for an older set must
     * not land in the new one.
     */
    private void fetchArt(ArtRef ref, int generation) {
        Option<String> uri = artFetcher.fetch(ref.form(), ref.url());
        if (artGeneration.get() != generation) {
            return;
        }
        if (uri.isEmpty()) {
            artSkipped.incrementAndGet();
            return;
        }
        artQueue.offer(new PendingArt(ref.key(), uri.get()));
    }
}
