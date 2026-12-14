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
import vangogh.game.Game;
import vangogh.game.GameDetail;
import vangogh.game.GameService;
import vangogh.game.IgdbGameService;
import vangogh.llm.Form;
import vangogh.net.ApiKeys;
import vangogh.recommend.PickResolver;
import vangogh.recommend.RecommendationService;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Vavr-based rewrite: the game fetch returns an {@link Either} value and runs
 * on the IO pool. The {@code @KremaCommand} handler only <em>kicks off</em>
 * the fetch and returns at once — it runs on the Krema UI thread, and blocking
 * it on network I/O (the old {@code future.get()}) froze the whole window for
 * the round-trip. The resolved list (or error) lands in a one-slot holder that
 * the {@code pollGameData} drain — itself a synchronous UI-thread command, per
 * the Windows Krema engine.eval constraint — hands to the page. Posters are
 * prefetched on the IO pool via {@link Future#traverse} and delivered through
 * the {@code pollGamePosters} drain, which doubles as the completion signal
 * (returns −1 when nothing is pending).
 */
public class GameController {

    private static final int IO_THREADS = 6;

    private volatile EventEmitter events;
    private final GameService service;
    private final ExecutorService executor;
    private final PickResolver<Game> resolver;
    private final RecommendationService recommendations;
    private final TrendingCache cache;

    private final AtomicInteger generation = new AtomicInteger();

    private record PendingPoster(int id, String dataUri) {}

    private final ConcurrentLinkedQueue<PendingPoster> posterQueue = new ConcurrentLinkedQueue<>();
    private final AtomicInteger posterTotal = new AtomicInteger();
    private final AtomicInteger posterDelivered = new AtomicInteger();
    private final AtomicInteger posterSkipped = new AtomicInteger();

    /**
     * The current result set's poster sources, so a re-arm can retry exactly
     * the images that failed. Cleared by the next request.
     */
    private record PosterRef(String id, String url) {}

    private final java.util.Set<String> posterFailed = ConcurrentHashMap.newKeySet();
    private volatile int posterRefsGen = -1;
    private volatile java.util.List<PosterRef> posterRefs = java.util.List.of();

    /** One-slot handoff for the latest completed fetch (written by the IO pool, drained on the UI thread). */
    private final LatestResult<Either<FetchError, java.util.List<Game>>> pendingData = new LatestResult<>();

    /** The reply the data drain hands the page (Gson-serialized; null fields omitted). */
    public record GameDataReply(int generation, String status, String error, java.util.List<Game> items) {}

    public GameController() {
        this(TrendingCache.disabled());
    }

    /** The app's controller: trending snapshots persist under {@code ~/.van-gogh/trending}. */
    public GameController(TrendingCache cache) {
        this(new IgdbGameService(ApiKeys.igdbClientId(), ApiKeys.igdbClientSecret()),
                newIoPool(), null, cache);
    }

    /** Package-private constructor used by tests. */
    GameController(GameService service) {
        this(service, newIoPool(), null, TrendingCache.disabled());
    }

    /** Package-private seam: lets a test inject the pool it will shut down. */
    GameController(GameService service, ExecutorService executor) {
        this(service, executor, null, TrendingCache.disabled());
    }

    /** Package-private seam: tests inject the engine and its stubbed model call. */
    GameController(GameService service, ExecutorService executor,
                   RecommendationService recommendations) {
        this(service, executor, recommendations, TrendingCache.disabled());
    }

    /** Package-private seam: tests inject the engine, its model call and the cache. */
    GameController(GameService service, ExecutorService executor,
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
     * Kicks off the TheGamesDB fetch on the IO pool and returns the request's
     * generation immediately — never blocks on network I/O.
     *
     * <p>{@code refresh=false} serves the last trending snapshot when there is
     * one; {@code refresh=true} bypasses it and overwrites it on success. A
     * search or recommendation never reads or writes the snapshot.
     */
    @KremaCommand
    public int requestGames(String kind, String query, boolean refresh) {
        int gen = generation.incrementAndGet();
        resetPosterTracking();
        pendingData.clear();
        boolean trending = isTrending(kind, query);

        Future.of(executor, () -> loadGames(kind, query, trending, refresh))
                .onComplete(result -> deliverData(gen, trending, result));
        return gen;
    }

    /** The same branch {@link #fetchGames} takes: only that path is cacheable. */
    private static boolean isTrending(String kind, String query) {
        if ("recommend".equalsIgnoreCase(kind)) {
            return false;
        }
        return !"search".equalsIgnoreCase(kind) || query == null || query.trim().isEmpty();
    }

    private record Loaded(Either<FetchError, java.util.List<Game>> data,
                          Option<java.util.Map<String, String>> artwork) {}

    private Loaded loadGames(String kind, String query, boolean trending, boolean refresh) {
        if (trending && !refresh) {
            Option<TrendingCache.Snapshot<Game>> cached = cache.read("game", Game.class);
            if (cached.isDefined()) {
                TrendingCache.Snapshot<Game> snapshot = cached.get();
                return new Loaded(Either.right(snapshot.items()), Option.some(snapshot.artwork()));
            }
        }
        return new Loaded(fetchGames(kind, query), Option.none());
    }

    private Either<FetchError, java.util.List<Game>> fetchGames(String kind, String query) {
        if ("recommend".equalsIgnoreCase(kind)) {
            return recommendations.recommend(Form.GAME, query, resolver)
                    .map(games -> List.ofAll(games)
                            .distinctBy(Game::id)
                            .toJavaList());
        }
        return "search".equalsIgnoreCase(kind)
                ? service.searchGames(query)
                : service.fetchTrending();
    }

    /**
     * Runs on the IO pool: joins the fetch result, fans out poster prefetch,
     * and parks the outcome for the {@code pollGameData} drain. Stale
     * completions (a newer request superseded this one) are dropped.
     *
     * <p>A snapshot hit skips the network entirely: its stored artwork is queued
     * for the same poster drain, so the page sees one delivery path either way.
     */
    private void deliverData(int gen, boolean trending, Try<Loaded> result) {
        if (generation.get() != gen) {
            return;
        }
        Loaded loaded = result.isFailure()
                ? new Loaded(
                        Either.left(new FetchError.Transport("TheGamesDB request", result.getCause())),
                        Option.none())
                : result.get();
        Either<FetchError, java.util.List<Game>> either = loaded.data();
        java.util.List<Game> games = either.isRight() ? either.get() : java.util.List.of();
        // Remember this request's poster sources before the data drain runs, so
        // a re-arm after the drain can retry only the images that failed.
        setPosterRefs(gen, games);

        if (loaded.artwork().isDefined()) {
            java.util.Map<String, String> artwork = loaded.artwork().get();
            java.util.List<PendingPoster> replay = new java.util.ArrayList<>();
            artwork.forEach((id, dataUri) -> io.vavr.control.Try
                    .of(() -> Integer.parseInt(id))
                    .toOption()
                    .peek(key -> replay.add(new PendingPoster(key, dataUri))));
            // Count what actually queued, so one unreadable key cannot stall
            // the drain short of its −1 completion.
            posterTotal.set(replay.size());
            replay.forEach(posterQueue::offer);
            pendingData.park(gen, either);
            return;
        }

        List<Game> posterable = List.ofAll(games)
                .filter(g -> g.posterUrl() != null && !g.posterUrl().isEmpty());
        java.util.Map<String, String> artwork = new ConcurrentHashMap<>();

        // Total is set BEFORE the data drain can hand the page this request's
        // items, so a pollGamePosters issued after render never observes a
        // stale count.
        posterTotal.set(posterable.size());
        Future.traverse(executor, posterable, game ->
                Future.run(executor, () -> fetchAndOffer(game.id(), game.posterUrl(), gen, artwork)))
                .onComplete(ignore -> writeSnapshot(gen, trending, either, games, artwork));

        // Set last: the drain hands the page items only after the poster
        // bookkeeping above is in place. park() drops the result if a newer
        // request took over while this one was computing.
        pendingData.park(gen, either);
    }

    /** One write, after every poster fetch has settled; only the newest generation writes. */
    private void writeSnapshot(int gen, boolean trending,
                               Either<FetchError, java.util.List<Game>> either,
                               java.util.List<Game> games,
                               java.util.Map<String, String> artwork) {
        if (!trending || generation.get() != gen || either.isLeft() || games.isEmpty()) {
            return;
        }
        cache.write("game", games, artwork);
    }

    /**
     * The data drain: returns the latest completed fetch for the page's own
     * generation, or a pending/superseded marker. Synchronous on the UI thread,
     * so the reply's engine.eval always fires (Windows Krema constraint).
     */
    @KremaCommand
    public GameDataReply pollGameData(int generation) {
        // A newer request owns the grid; this poller must stop quietly rather
        // than accept whatever happens to be parked.
        if (this.generation.get() > generation) {
            return new GameDataReply(generation, "superseded", null, null);
        }
        return pendingData.take(generation).fold(
                () -> new GameDataReply(generation, "pending", null, null),
                either -> either.fold(
                        error -> new GameDataReply(
                                generation, "error", FetchError.uiMessage(error), null),
                        games -> new GameDataReply(generation, "done", null, games)));
    }

    @KremaCommand
    public int pollGamePosters() {
        PendingPoster pending;
        while ((pending = posterQueue.poll()) != null) {
            if (events != null) {
                events.emit("gamePoster", Map.of("id", pending.id(), "dataUri", pending.dataUri()));
            }
            posterDelivered.incrementAndGet();
        }
        int outstanding = posterTotal.get() - posterDelivered.get() - posterSkipped.get();
        if (posterQueue.isEmpty() && outstanding <= 0) {
            return -1;
        }
        return Math.max(outstanding, 0);
    }

    /**
     * Re-arms the posters that failed for the result set on screen, so a Home
     * search row's skipped card gets a second chance without re-running the
     * search or the recommendation. Returns the outstanding count, or −1 when
     * every fetchable card already has one.
     */
    @KremaCommand
    public int refreshGamePosters() {
        int gen = generation.get();
        if (posterRefsGen != gen) {
            return -1;
        }
        int outstanding = posterTotal.get() - posterDelivered.get() - posterSkipped.get();
        if (outstanding > 0) {
            return outstanding; // the first stream is still landing
        }
        java.util.List<PosterRef> retry = new java.util.ArrayList<>();
        for (PosterRef ref : posterRefs) {
            if (posterFailed.remove(ref.id())) {
                retry.add(ref);
            }
        }
        if (retry.isEmpty()) {
            return -1;
        }
        posterTotal.addAndGet(retry.size());
        for (PosterRef ref : retry) {
            executor.submit(() -> retryPoster(ref, gen));
        }
        return retry.size();
    }

    /** Remembers the result set's poster sources, replacing the previous set's. */
    private void setPosterRefs(int gen, java.util.List<Game> games) {
        java.util.List<PosterRef> refs = new java.util.ArrayList<>();
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (Game game : games) {
            String url = game.posterUrl();
            String id = String.valueOf(game.id());
            if (url != null && !url.isEmpty() && seen.add(id)) {
                refs.add(new PosterRef(id, url));
            }
        }
        posterFailed.clear();
        posterRefs = java.util.List.copyOf(refs);
        posterRefsGen = gen;
    }

    private void retryPoster(PosterRef ref, int gen) {
        fetchPoster(Integer.parseInt(ref.id()), ref.url(), gen)
                .filter(ignore -> generation.get() == gen)
                .peek(uri -> posterQueue.offer(
                        new PendingPoster(Integer.parseInt(ref.id()), uri)));
    }

    /** Clears the poster bookkeeping for a fresh render (UI-thread only). */
    private void resetPosterTracking() {
        posterQueue.clear();
        posterTotal.set(0);
        posterDelivered.set(0);
        posterSkipped.set(0);
        posterFailed.clear();
        posterRefs = java.util.List.of();
        posterRefsGen = -1;
    }

    private void fetchAndOffer(int id, String posterUrl, int gen,
                               java.util.Map<String, String> artwork) {
        Option<String> uri = fetchPoster(id, posterUrl, gen);
        if (uri.isEmpty()) {
            return;
        }
        artwork.put(String.valueOf(id), uri.get());
        posterQueue.offer(new PendingPoster(id, uri.get()));
    }

    /** One poster fetch plus the failure bookkeeping a re-arm reads. */
    private Option<String> fetchPoster(int id, String posterUrl, int gen) {
        String key = String.valueOf(id);
        Option<String> uri = service.posterDataUri(posterUrl)
                .filter(ignore -> generation.get() == gen);
        if (uri.isEmpty()) {
            if (generation.get() == gen) {
                posterSkipped.incrementAndGet();
                posterFailed.add(key);
            }
            return Option.none();
        }
        posterFailed.remove(key);
        return uri;
    }

    // -------------------------------------------------------------- detail

    /** One-slot handoff for the latest completed detail fetch. */
    private final LatestResult<Either<FetchError, GameDetail>> pendingDetail = new LatestResult<>();

    private record ArtRef(String slot, String url) {}

    private record PendingArt(String slot, String dataUri) {}

    private final AtomicInteger detailGeneration = new AtomicInteger();

    private final ConcurrentLinkedQueue<PendingArt> detailArtQueue = new ConcurrentLinkedQueue<>();
    private final AtomicInteger detailArtTotal = new AtomicInteger();
    private final AtomicInteger detailArtDelivered = new AtomicInteger();
    private final AtomicInteger detailArtSkipped = new AtomicInteger();

    /** The detail drain's reply; artwork arrives separately as gameDetailArt events. */
    public record GameDetailReply(int generation, String status, String error, GameDetail detail) {}

    /**
     * Kicks off the game-detail fetch and returns its generation at once (the
     * UI thread never blocks on network I/O). The page polls
     * {@link #pollGameDetail(int)} until the detail or an error arrives, then
     * {@link #pollGameDetailArt()} for the streamed artwork.
     *
     * <p>Its own generation counter means opening a game cannot supersede the
     * grid request (or its poster stream) and vice versa.
     */
    @KremaCommand
    public int requestGameDetail(int id) {
        int gen = detailGeneration.incrementAndGet();
        pendingDetail.clear();
        resetDetailArt();

        Future.of(executor, () -> service.gameDetail(id))
                .onComplete(result -> deliverDetail(gen, result));
        return gen;
    }

    /**
     * Fans out the artwork fetches. The total is set before the detail drain
     * can hand the page this request, so a poll issued right after render
     * never sees a stale count.
     */
    private void queueDetailArt(GameDetail detail, int gen) {
        java.util.List<ArtRef> refs = new java.util.ArrayList<>();
        addArtRef(refs, "boxart", detail.boxartUrl());
        addArtRef(refs, "hero", detail.heroUrl());
        java.util.List<String> stills = detail.stillUrls();
        for (int i = 0; i < stills.size(); i++) {
            addArtRef(refs, "still:" + i, stills.get(i));
        }
        for (GameDetail.Related related : detail.related()) {
            addArtRef(refs, "related:" + related.id(), related.posterUrl());
        }

        detailArtTotal.set(refs.size());
        Future.traverse(executor, io.vavr.collection.List.ofAll(refs),
                ref -> Future.run(executor, () -> fetchDetailArt(ref, gen)));
    }

    private static void addArtRef(java.util.List<ArtRef> refs, String slot, String url) {
        if (url != null && !url.isEmpty()) {
            refs.add(new ArtRef(slot, url));
        }
    }

    private void deliverDetail(int gen, Try<Either<FetchError, GameDetail>> result) {
        if (detailGeneration.get() != gen) {
            return;
        }
        Either<FetchError, GameDetail> either = result.isFailure()
                ? Either.left(new FetchError.Transport("TheGamesDB game", result.getCause()))
                : result.get();

        either.peek(detail -> queueDetailArt(detail, gen));
        pendingDetail.park(gen, either);
    }

    /**
     * The detail drain: the latest completed fetch for the page's generation,
     * or a pending/superseded marker. Synchronous on the UI thread.
     */
    @KremaCommand
    public GameDetailReply pollGameDetail(int generation) {
        if (detailGeneration.get() > generation) {
            return new GameDetailReply(generation, "superseded", null, null);
        }
        return pendingDetail.take(generation).fold(
                () -> new GameDetailReply(generation, "pending", null, null),
                either -> either.fold(
                        error -> new GameDetailReply(
                                generation, "error", FetchError.uiMessage(error), null),
                        detail -> new GameDetailReply(generation, "done", null, detail)));
    }

    /**
     * The artwork drain: emits one {@code gameDetailArt} event per queued
     * image ({@code {slot, dataUri}}) and returns the outstanding count, or −1
     * when the stream for this detail is complete.
     */
    @KremaCommand
    public int pollGameDetailArt() {
        PendingArt pending;
        while ((pending = detailArtQueue.poll()) != null) {
            if (events != null) {
                events.emit("gameDetailArt",
                        Map.of("slot", pending.slot(), "dataUri", pending.dataUri()));
            }
            detailArtDelivered.incrementAndGet();
        }
        int outstanding = detailArtTotal.get() - detailArtDelivered.get() - detailArtSkipped.get();
        if (detailArtQueue.isEmpty() && outstanding <= 0) {
            return -1;
        }
        return Math.max(outstanding, 0);
    }

    private void resetDetailArt() {
        detailArtQueue.clear();
        detailArtTotal.set(0);
        detailArtDelivered.set(0);
        detailArtSkipped.set(0);
    }

    private void fetchDetailArt(ArtRef ref, int gen) {
        Option<String> uri = service.detailImageDataUri(ref.url())
                .filter(ignore -> detailGeneration.get() == gen);
        if (uri.isEmpty()) {
            if (detailGeneration.get() == gen) {
                detailArtSkipped.incrementAndGet();
            }
            return;
        }
        detailArtQueue.offer(new PendingArt(ref.slot(), uri.get()));
    }

}
