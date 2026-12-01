package vangogh.controller;

import build.krema.core.KremaCommand;
import build.krema.core.event.EventEmitter;
import io.vavr.collection.List;
import io.vavr.concurrent.Future;
import io.vavr.control.Either;
import io.vavr.control.Option;
import io.vavr.control.Try;
import vangogh.cache.TrendingCache;
import vangogh.error.FetchError;
import vangogh.llm.Form;
import vangogh.music.GeniusMusicService;
import vangogh.music.Song;
import vangogh.music.SongDetail;
import vangogh.recommend.PickResolver;
import vangogh.recommend.RecommendationService;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

public class GeniusController {

    private static final int IO_THREADS = 6;

    private volatile EventEmitter events;
    private final GeniusMusicService service;
    private final ExecutorService executor;
    private final PickResolver<Song> resolver;
    private final RecommendationService recommendations;
    private final TrendingCache cache;

    private final AtomicInteger generation = new AtomicInteger();

    private record PendingPoster(String id, String dataUri) {}

    private final ConcurrentLinkedQueue<PendingPoster> posterQueue = new ConcurrentLinkedQueue<>();
    private final AtomicInteger posterTotal = new AtomicInteger();
    private final AtomicInteger posterDelivered = new AtomicInteger();
    private final AtomicInteger posterSkipped = new AtomicInteger();

    private final LatestResult<Either<FetchError, java.util.List<Song>>> pendingData = new LatestResult<>();

    private record DetailOutcome(Either<FetchError, SongDetail> result, String artDataUri) {}

    private final AtomicInteger detailGeneration = new AtomicInteger();
    private final LatestResult<DetailOutcome> pendingDetail = new LatestResult<>();

    public record MusicDataReply(int generation, String status, String error, java.util.List<Song> items) {}
    public record SongDetailReply(int generation, String status, String error,
                                  SongDetail detail, String artDataUri) {}

    public GeniusController() {
        this(TrendingCache.disabled());
    }

    /** The app's controller: trending snapshots persist under {@code ~/.van-gogh/trending}. */
    public GeniusController(TrendingCache cache) {
        this(new GeniusMusicService(), newIoPool(), null, cache);
    }

    /** Package-private constructor used by tests. */
    GeniusController(GeniusMusicService service) {
        this(service, newIoPool(), null, TrendingCache.disabled());
    }

    /** Package-private seam: lets a test inject the pool it will shut down. */
    GeniusController(GeniusMusicService service, ExecutorService executor) {
        this(service, executor, null, TrendingCache.disabled());
    }

    /** Package-private seam: tests inject the engine and its stubbed model call. */
    GeniusController(GeniusMusicService service, ExecutorService executor,
                     RecommendationService recommendations) {
        this(service, executor, recommendations, TrendingCache.disabled());
    }

    /** Package-private seam: tests inject the engine, its model call and the cache. */
    GeniusController(GeniusMusicService service, ExecutorService executor,
                     RecommendationService recommendations, TrendingCache cache) {
        this.service = service;
        this.executor = executor;
        this.resolver = service.resolver();
        this.recommendations = recommendations != null
                ? recommendations
                : new RecommendationService(executor);
        this.cache = cache;
    }

    private static ExecutorService newIoPool() {
        return Executors.newFixedThreadPool(IO_THREADS, runnable -> {
            Thread thread = new Thread(runnable, "van-gogh-io");
            thread.setDaemon(true);
            return thread;
        });
    }

    public void setEventEmitter(EventEmitter events) {
        this.events = events;
    }

    /**
     * Kicks off the Genius fetch on the IO pool and returns the request's
     * generation immediately — never blocks on network I/O.
     *
     * <p>{@code refresh=false} serves the last trending snapshot when there is
     * one; {@code refresh=true} bypasses it and overwrites it on success. A
     * search or recommendation never reads or writes the snapshot.
     */
    @KremaCommand
    public int requestGeniusMusic(String kind, String query, boolean refresh) {
        int gen = generation.incrementAndGet();
        resetPosterTracking();
        pendingData.clear();
        boolean trending = isTrending(kind, query);

        Future.of(executor, () -> loadSongs(kind, query, trending, refresh))
                .onComplete(result -> deliverData(gen, trending, result));
        return gen;
    }

    /** The same branch {@link #fetchSongs} takes: only that path is cacheable. */
    private static boolean isTrending(String kind, String query) {
        if ("recommend".equalsIgnoreCase(kind)) {
            return false;
        }
        return !"search".equalsIgnoreCase(kind) || query == null || query.trim().isEmpty();
    }

    private record Loaded(Either<FetchError, java.util.List<Song>> data,
                          Option<java.util.Map<String, String>> artwork) {}

    private Loaded loadSongs(String kind, String query, boolean trending, boolean refresh) {
        if (trending && !refresh) {
            Option<TrendingCache.Snapshot<Song>> cached = cache.read("music", Song.class);
            if (cached.isDefined()) {
                TrendingCache.Snapshot<Song> snapshot = cached.get();
                return new Loaded(Either.right(snapshot.items()), Option.some(snapshot.artwork()));
            }
        }
        return new Loaded(fetchSongs(kind, query), Option.none());
    }

    private Either<FetchError, java.util.List<Song>> fetchSongs(String kind, String query) {
        if ("recommend".equalsIgnoreCase(kind)) {
            return recommendations.recommend(Form.MUSIC, query, resolver)
                    .map(songs -> List.ofAll(songs)
                            .distinctBy(Song::id)
                            .toJavaList());
        }
        return "search".equalsIgnoreCase(kind)
                ? service.searchSongs(query)
                : service.fetchTrending();
    }

    /**
     * A snapshot hit skips the network entirely: its stored artwork is queued
     * for the same poster drain, so the page sees one delivery path either way.
     */
    private void deliverData(int gen, boolean trending, Try<Loaded> result) {
        if (generation.get() != gen) {
            return;
        }
        Loaded loaded = result.isFailure()
                ? new Loaded(
                        Either.left(new FetchError.Transport("Genius request", result.getCause())),
                        Option.none())
                : result.get();
        Either<FetchError, java.util.List<Song>> either = loaded.data();

        if (loaded.artwork().isDefined()) {
            java.util.Map<String, String> artwork = loaded.artwork().get();
            posterTotal.set(artwork.size());
            artwork.forEach((id, dataUri) -> posterQueue.offer(new PendingPoster(id, dataUri)));
            pendingData.park(gen, either);
            return;
        }

        java.util.List<Song> songs = either.isRight() ? either.get() : java.util.List.of();
        List<Song> posterable = List.ofAll(songs)
                .filter(a -> a.posterUrl() != null && !a.posterUrl().isEmpty());
        java.util.Map<String, String> artwork = new ConcurrentHashMap<>();

        posterTotal.set(posterable.size());
        Future.traverse(executor, posterable, song ->
                Future.run(executor, () -> fetchAndOffer(song.id(), song.posterUrl(), gen, artwork)))
                .onComplete(ignore -> writeSnapshot(gen, trending, either, songs, artwork));

        pendingData.park(gen, either);
    }

    /** One write, after every poster fetch has settled; only the newest generation writes. */
    private void writeSnapshot(int gen, boolean trending,
                               Either<FetchError, java.util.List<Song>> either,
                               java.util.List<Song> songs,
                               java.util.Map<String, String> artwork) {
        if (!trending || generation.get() != gen || either.isLeft() || songs.isEmpty()) {
            return;
        }
        cache.write("music", songs, artwork);
    }

    @KremaCommand
    public MusicDataReply pollGeniusMusicData(int generation) {
        if (this.generation.get() > generation) {
            return new MusicDataReply(generation, "superseded", null, null);
        }
        return pendingData.take(generation).fold(
                () -> new MusicDataReply(generation, "pending", null, null),
                either -> either.fold(
                        error -> new MusicDataReply(
                                generation, "error", FetchError.uiMessage(error), null),
                        songs -> new MusicDataReply(generation, "done", null, songs)));
    }

    /**
     * Kick off the song-detail fetch and return its generation at once (the UI
     * thread never blocks on network I/O). The page then polls
     * {@link #pollSongDetail(int)} until the detail or an error arrives.
     *
     * <p>Uses its own generation counter: opening a detail must not supersede a
     * list request (or its poster stream) that is still in flight.
     */
    @KremaCommand
    public int requestSongDetail(String id) {
        int gen = detailGeneration.incrementAndGet();
        pendingDetail.clear();

        Future.of(executor, () -> {
            Either<FetchError, SongDetail> result = service.songDetail(id);
            String art = result.isRight()
                    ? service.posterDataUri(result.get().artUrl()).getOrElse("")
                    : "";
            return new DetailOutcome(result, art);
        }).onComplete(result -> deliverDetail(gen, result));
        return gen;
    }

    private void deliverDetail(int gen, Try<DetailOutcome> result) {
        if (detailGeneration.get() != gen) {
            return;
        }
        DetailOutcome outcome = result.isFailure()
                ? new DetailOutcome(
                        Either.left(new FetchError.Transport("Genius song", result.getCause())), "")
                : result.get();
        pendingDetail.park(gen, outcome);
    }

    @KremaCommand
    public SongDetailReply pollSongDetail(int generation) {
        if (detailGeneration.get() > generation) {
            return new SongDetailReply(generation, "superseded", null, null, null);
        }
        return pendingDetail.take(generation).fold(
                () -> new SongDetailReply(generation, "pending", null, null, null),
                outcome -> outcome.result().fold(
                        error -> new SongDetailReply(generation,
                                "error", FetchError.uiMessage(error), null, null),
                        detail -> new SongDetailReply(generation,
                                "done", null, detail, outcome.artDataUri())));
    }

    @KremaCommand
    public int pollGeniusMusicPosters() {
        PendingPoster pending;
        while ((pending = posterQueue.poll()) != null) {
            if (events != null) {
                events.emit("musicPoster", Map.of("id", pending.id(), "dataUri", pending.dataUri()));
            }
            posterDelivered.incrementAndGet();
        }
        int outstanding = posterTotal.get() - posterDelivered.get() - posterSkipped.get();
        if (posterQueue.isEmpty() && outstanding <= 0) {
            return -1;
        }
        return Math.max(outstanding, 0);
    }

    private void resetPosterTracking() {
        posterQueue.clear();
        posterTotal.set(0);
        posterDelivered.set(0);
        posterSkipped.set(0);
    }

    private void fetchAndOffer(String id, String posterUrl, int gen,
                               java.util.Map<String, String> artwork) {
        Option<String> uri = service.posterDataUri(posterUrl)
                .filter(ignore -> generation.get() == gen);
        if (uri.isEmpty()) {
            if (generation.get() == gen) {
                posterSkipped.incrementAndGet();
            }
            return;
        }
        artwork.put(id, uri.get());
        posterQueue.offer(new PendingPoster(id, uri.get()));
    }
}
