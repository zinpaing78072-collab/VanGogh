package vangogh.controller;

import build.krema.core.KremaCommand;
import build.krema.core.event.EventEmitter;
import com.fasterxml.jackson.databind.JsonNode;
import io.vavr.control.Option;
import vangogh.error.FetchError;
import vangogh.home.HomeArtStore;
import vangogh.home.HomeSet;
import vangogh.home.HomeSetStore;
import vangogh.home.HomeSnapshot;
import vangogh.library.DefaultLibraryArtFetcher;
import vangogh.library.LibraryArtFetcher;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Home IPC: the cached set, its artwork cache and the artwork stream.
 *
 * <p>Loading and saving touch local files, so they are synchronous on the UI
 * thread (the Windows Krema constraint). Artwork is the only asynchronous part:
 * {@link #refreshHomeArt()} arms a queue on the IO pool and the page drains it
 * through {@link #pollHomeArt()}, exactly like the library and browse poster
 * streams.
 *
 * <p>Fetched images are kept in {@code home-art.json} beside the set, so the
 * next launch paints complete rails with no network: {@link #loadHomeSet()}
 * returns the cached artwork with the set, and a refresh only fetches the cards
 * that have no entry yet. The cache is pruned when a new set replaces the old
 * one, so it never grows beyond what the current rows can show.
 */
public class HomeController {

    private static final int IO_THREADS = 4;

    private final HomeSetStore store;
    private final HomeArtStore artStore;
    private final LibraryArtFetcher artFetcher;
    private final ExecutorService executor;

    private volatile EventEmitter events;

    /** The set the page last loaded; the art stream is armed for this one. */
    private volatile HomeSet loaded;

    /** Artwork for the loaded set, keyed {@code form:sourceId}. */
    private final Map<String, String> artCache = new ConcurrentHashMap<>();
    private volatile boolean artLoaded;
    private volatile String artBuiltAt = "";

    /** True when the cache holds entries the file does not; written on completion. */
    private final AtomicBoolean artDirty = new AtomicBoolean();

    private record ArtRef(String key, String form, String url) {}

    private record PendingArt(String key, String dataUri) {}

    private final ConcurrentLinkedQueue<PendingArt> artQueue = new ConcurrentLinkedQueue<>();
    private final AtomicInteger artTotal = new AtomicInteger();
    private final AtomicInteger artDelivered = new AtomicInteger();
    private final AtomicInteger artSkipped = new AtomicInteger();
    private final AtomicInteger artGeneration = new AtomicInteger();

    public record SaveReply(String status, String error, Map<String, String> art) {
        static SaveReply ok(Map<String, String> art) {
            return new SaveReply("ok", null, Map.copyOf(art));
        }

        static SaveReply error(String message) {
            return new SaveReply("error", message, Map.of());
        }
    }

    public HomeController() {
        this(new HomeSetStore(), new HomeArtStore(), new DefaultLibraryArtFetcher(),
                Executors.newFixedThreadPool(IO_THREADS));
    }

    /** Package-private seam: tests use temp files and a stub fetcher. */
    HomeController(HomeSetStore store, HomeArtStore artStore, LibraryArtFetcher artFetcher,
                   ExecutorService executor) {
        this.store = store;
        this.artStore = artStore;
        this.artFetcher = artFetcher;
        this.executor = executor;
    }

    public void setEventEmitter(EventEmitter events) {
        this.events = events;
    }

    /**
     * The stored set (or the shipped sample) plus every cached image for it, so
     * the first paint is complete. Null when neither is readable.
     */
    @KremaCommand
    public HomeSnapshot loadHomeSet() {
        HomeSet set = store.load().getOrNull();
        loaded = set;
        if (set == null) {
            artLoaded = true;
            artCache.clear();
            return null;
        }
        ensureArtLoaded();
        artBuiltAt = set.builtAt();
        return new HomeSnapshot(set, artFor(set));
    }

    /**
     * Writes a freshly printed set. All-or-nothing: the page only calls this
     * after all four rows resolved, and an invalid shape is refused here. The
     * artwork cache is pruned to the new rows and handed back, so a repeated
     * card keeps its picture instead of flashing a placeholder.
     */
    @KremaCommand
    public SaveReply saveHomeSet(HomeSet set) {
        return store.save(set).fold(
                error -> SaveReply.error(FetchError.uiMessage(error)),
                saved -> {
                    loaded = saved;
                    artBuiltAt = saved.builtAt();
                    ensureArtLoaded();
                    artCache.keySet().retainAll(keys(saved));
                    Map<String, String> kept = Map.copyOf(artCache);
                    // Best effort: a set that saved is a success even if the
                    // cache file could not be written.
                    artStore.save(saved.builtAt(), kept);
                    artDirty.set(false);
                    return SaveReply.ok(kept);
                });
    }

    /**
     * Arms the artwork queue for the set the page is showing and returns the
     * number of images it will fetch (−1 when every card is already cached).
     */
    @KremaCommand
    public int refreshHomeArt() {
        HomeSet set = loaded;
        if (set == null) {
            set = store.load().getOrNull();
            loaded = set;
            if (set != null) {
                ensureArtLoaded();
                artBuiltAt = set.builtAt();
            }
        }
        if (set == null) {
            return -1;
        }

        int generation = artGeneration.incrementAndGet();
        artQueue.clear();
        artDelivered.set(0);
        artSkipped.set(0);

        // Cache only, fetch the misses: a card that already has a picture is
        // never downloaded twice.
        List<ArtRef> missing = collect(set).stream()
                .filter(ref -> !artCache.containsKey(ref.key()))
                .toList();
        artTotal.set(missing.size());
        for (ArtRef ref : missing) {
            executor.submit(() -> fetchArt(ref, generation));
        }
        return missing.isEmpty() ? -1 : missing.size();
    }

    /**
     * Artwork drain: emits one {@code homeArt} event per fetched image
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
            // One write per completed stream, on the same thread that already
            // reads the set at launch: the cache is on disk before the page
            // stops polling, so a quick quit cannot lose the launch's images.
            persistArt();
            return -1;
        }
        return Math.max(outstanding, 0);
    }

    /** The cache is loaded once per controller: it only changes through us. */
    private void ensureArtLoaded() {
        if (artLoaded) {
            return;
        }
        artLoaded = true;
        artCache.putAll(artStore.load());
    }

    /** The cached entries the given set can actually show. */
    private Map<String, String> artFor(HomeSet set) {
        Set<String> keys = keys(set);
        Map<String, String> art = new LinkedHashMap<>();
        artCache.forEach((key, uri) -> {
            if (keys.contains(key)) {
                art.put(key, uri);
            }
        });
        return art;
    }

    /**
     * Writes the cache when a stream finished with new entries. An interrupted
     * stream keeps the flag set, so the next completed stream writes everything
     * — including images whose own poll never ran.
     */
    private void persistArt() {
        if (!artDirty.getAndSet(false)) {
            return;
        }
        artStore.save(artBuiltAt, Map.copyOf(artCache));
    }

    private static Set<String> keys(HomeSet set) {
        Set<String> keys = new HashSet<>();
        for (String form : HomeSet.FORMS) {
            JsonNode row = set.rows().path(form);
            if (!row.isArray()) {
                continue;
            }
            for (JsonNode item : row) {
                String id = idOf(item);
                if (!id.isBlank()) {
                    keys.add(form + ":" + id);
                }
            }
        }
        return keys;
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
                String id = idOf(item);
                String url = urlOf(item);
                String key = form + ":" + id;
                if (id.isBlank() || url.isBlank() || !seen.add(key)) {
                    continue;
                }
                refs.add(new ArtRef(key, form, url));
            }
        }
        return refs;
    }

    /** The source id: a number (movie, game) or a string (music, book key). */
    private static String idOf(JsonNode item) {
        String id = text(item, "id");
        return id.isBlank() ? text(item, "workKey") : id;
    }

    private static String urlOf(JsonNode item) {
        String url = text(item, "posterUrl");
        return url.isBlank() ? text(item, "coverUrl") : url;
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node.path(field);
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
        artCache.put(ref.key(), uri.get());
        artDirty.set(true);
        artQueue.offer(new PendingArt(ref.key(), uri.get()));
    }
}
