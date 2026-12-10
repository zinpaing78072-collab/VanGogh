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
 * that have no entry yet. The cache is pruned on every save, so it never grows
 * beyond what the last two sets can show.
 */
public class HomeController {

    private static final int IO_THREADS = 4;

    private final HomeSetStore store;
    private final HomeArtStore artStore;
    private final LibraryArtFetcher artFetcher;
    private final ExecutorService executor;

    private volatile EventEmitter events;

    /** The set the page last loaded or saved; the art stream can drain for this one. */
    private volatile HomeSet loaded;

    /**
     * The set {@link #loaded} replaced. A Surprise print saves the next set
     * while the page still shows this one, so a reveal's retry has to be able
     * to name it.
     */
    private volatile HomeSet previous;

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
                    previous = loaded;
                    loaded = saved;
                    artBuiltAt = saved.builtAt();
                    ensureArtLoaded();
                    // Keep the previous set's pictures too: the page may still
                    // be showing it, and its re-arm must not fetch them again.
                    Set<String> keep = new HashSet<>(keys(saved));
                    if (previous != null) {
                        keep.addAll(keys(previous));
                    }
                    artCache.keySet().retainAll(keep);
                    Map<String, String> kept = Map.copyOf(artFor(saved));
                    // Best effort: a set that saved is a success even if the
                    // cache file could not be written. Only the new set's
                    // entries are written; the rest are for the page on screen.
                    artStore.save(saved.builtAt(), kept);
                    artDirty.set(false);
                    return SaveReply.ok(kept);
                });
    }

    /**
     * Arms the artwork queue for the set the page names and returns the number
     * of images it will fetch (−1 when every card is already cached).
     *
     * <p>The page passes the {@code builtAt} it is showing. Surprise prints the
     * next set in the background, so {@link #loaded} may already be that newer
     * set while the old one is still on screen; draining by name keeps a
     * reveal's retry on the cards the person can actually see. A blank or
     * unknown name falls back to the latest set.
     */
    @KremaCommand
    public int refreshHomeArt(String builtAt) {
        HomeSet set = setFor(builtAt);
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

    /** The set the page is draining: the named one, else the latest. */
    private HomeSet setFor(String builtAt) {
        HomeSet latest = loaded;
        HomeSet before = previous;
        if (builtAt != null && !builtAt.isBlank()) {
            if (latest != null && builtAt.equals(latest.builtAt())) {
                return latest;
            }
            if (before != null && builtAt.equals(before.builtAt())) {
                return before;
            }
        }
        if (latest != null) {
            return latest;
        }
        HomeSet stored = store.load().getOrNull();
        loaded = stored;
        if (stored != null) {
            ensureArtLoaded();
            artBuiltAt = stored.builtAt();
        }
        return stored;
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
     * — including images whose own poll never ran. Only the latest set's
     * entries are written: the page may be draining an older one, but the file
     * is read back with {@link #loadHomeSet()}'s set, and extras would be
     * dropped there anyway.
     */
    private void persistArt() {
        if (!artDirty.getAndSet(false)) {
            return;
        }
        HomeSet set = loaded;
        artStore.save(artBuiltAt, set == null ? Map.copyOf(artCache) : Map.copyOf(artFor(set)));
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
