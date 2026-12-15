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
import vangogh.music.LyricsLine;
import vangogh.music.LyricsService;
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
    private final LyricsService lyrics;

    private final AtomicInteger generation = new AtomicInteger();

    private record PendingPoster(String id, String dataUri) {}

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

    private final LatestResult<Either<FetchError, java.util.List<Song>>> pendingData = new LatestResult<>();

    private record PendingDetailArt(String slot, String dataUri) {}

    private final AtomicInteger detailGeneration = new AtomicInteger();
    private final LatestResult<Either<FetchError, SongDetail>> pendingDetail = new LatestResult<>();

    private final ConcurrentLinkedQueue<PendingDetailArt> detailArtQueue = new ConcurrentLinkedQueue<>();
    private final AtomicInteger detailArtTotal = new AtomicInteger();
    private final AtomicInteger detailArtDelivered = new AtomicInteger();
    private final AtomicInteger detailArtSkipped = new AtomicInteger();

    /**
     * The lyrics lookup's one slot. Unlike the art queue it is a single value
     * that stays readable: the drain is idempotent so a page that was away
     * while the lookup finished still paints the lyrics on return.
     */
    private volatile LyricsOutcome lyricsOutcome = LyricsOutcome.pending();

    private record LyricsOutcome(String status, String error,
                                 java.util.List<LyricsLine> lines, boolean timed) {
        static LyricsOutcome pending() {
            return new LyricsOutcome("pending", null, java.util.List.of(), false);
        }
    }

    public record MusicDataReply(int generation, String status, String error, java.util.List<Song> items) {}
    public record SongDetailReply(int generation, String status, String error,
                                  SongDetail detail) {}
    public record SongLyricsReply(String status, String error,
                                  java.util.List<LyricsLine> lines, boolean timed) {}

    public GeniusController() {
        this(TrendingCache.disabled());
    }

    /** The app's controller: trending snapshots persist under {@code ~/.van-gogh/trending}. */
    public GeniusController(TrendingCache cache) {
        this(new GeniusMusicService(), newIoPool(), null, cache, new LyricsService());
    }

    /** Package-private constructor used by tests. */
    GeniusController(GeniusMusicService service) {
        this(service, newIoPool(), null, TrendingCache.disabled(), LyricsService.disabled());
    }

    /** Package-private seam: lets a test inject the pool it will shut down. */
    GeniusController(GeniusMusicService service, ExecutorService executor) {
        this(service, executor, null, TrendingCache.disabled(), LyricsService.disabled());
    }

    /** Package-private seam: tests inject the engine and its stubbed model call. */
    GeniusController(GeniusMusicService service, ExecutorService executor,
                     RecommendationService recommendations) {
        this(service, executor, recommendations, TrendingCache.disabled(), LyricsService.disabled());
    }

    /** Package-private seam: tests inject the engine, its model call and the cache. */
    GeniusController(GeniusMusicService service, ExecutorService executor,
                     RecommendationService recommendations, TrendingCache cache) {
        this(service, executor, recommendations, cache, LyricsService.disabled());
    }

    /** Package-private seam: tests inject the lyrics lookup too. */
    GeniusController(GeniusMusicService service, ExecutorService executor,
                     RecommendationService recommendations, TrendingCache cache,
                     LyricsService lyrics) {
        this.service = service;
        this.executor = executor;
        this.resolver = service.resolver();
        this.recommendations = recommendations != null
                ? recommendations
                : new RecommendationService(executor);
        this.cache = cache;
        this.lyrics = lyrics;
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
        java.util.List<Song> songs = either.isRight() ? either.get() : java.util.List.of();
        // Remember this request's poster sources before the data drain runs, so
        // a re-arm after the drain can retry only the images that failed.
        setPosterRefs(gen, songs);

        if (loaded.artwork().isDefined()) {
            java.util.Map<String, String> artwork = loaded.artwork().get();
            posterTotal.set(artwork.size());
            artwork.forEach((id, dataUri) -> posterQueue.offer(new PendingPoster(id, dataUri)));
            pendingData.park(gen, either);
            return;
        }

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
     * {@link #pollSongDetail(int)} until the detail or an error arrives, then
     * {@link #pollSongDetailArt()} for the streamed hero artwork and
     * {@link #pollSongDetailLyrics()} for the LRCLIB lyrics.
     *
     * <p>The hero image is deliberately NOT fetched here: in the old flow the
     * page waited for the API payload and the image download (with its proxy
     * failover) before it could paint. The detail is parked as soon as the API
     * answers; the artwork fans out after it and streams through its own drain.
     *
     * <p>Uses its own generation counter: opening a detail must not supersede a
     * list request (or its poster stream) that is still in flight.
     */
    @KremaCommand
    public int requestSongDetail(String id) {
        int gen = detailGeneration.incrementAndGet();
        pendingDetail.clear();
        resetDetailArt();
        lyricsOutcome = LyricsOutcome.pending();

        Future.of(executor, () -> service.songDetail(id))
                .onComplete(result -> deliverDetail(gen, result));
        return gen;
    }

    private void deliverDetail(int gen, Try<Either<FetchError, SongDetail>> result) {
        if (detailGeneration.get() != gen) {
            return;
        }
        Either<FetchError, SongDetail> either = result.isFailure()
                ? Either.left(new FetchError.Transport("Genius song", result.getCause()))
                : result.get();

        // Start the artwork before the drain can hand the page this request, so
        // the total is in place by the time the page's first art poll runs.
        either.peek(detail -> queueDetailArt(detail, gen));

        pendingDetail.park(gen, either);

        // The lyrics are a separate upstream (LRCLIB) and a separate drain:
        // the detail page paints first, the lyrics tile fills in behind it.
        either.peek(detail -> queueLyrics(detail, gen));
    }

    /**
     * The lyrics lookup, in the background. The page polls
     * {@link #pollSongDetailLyrics()} and shows "not found" when the record is
     * missing; a lookup failure surfaces as an error, never as fake lyrics.
     */
    private void queueLyrics(SongDetail detail, int gen) {
        Future.run(executor, () -> {
            LyricsOutcome outcome = lyrics.search(detail.title(), detail.artist()).fold(
                    error -> new LyricsOutcome(
                            "error", FetchError.uiMessage(error), java.util.List.of(), false),
                    result -> new LyricsOutcome(
                            result.status(), null, result.lines(), result.timed()));
            if (detailGeneration.get() == gen) {
                lyricsOutcome = outcome;
            }
        });
    }

    /** Idempotent lyric drain: the latest answer stays readable after it lands. */
    @KremaCommand
    public SongLyricsReply pollSongDetailLyrics() {
        LyricsOutcome outcome = lyricsOutcome;
        return new SongLyricsReply(
                outcome.status(), outcome.error(), outcome.lines(), outcome.timed());
    }

    /** One hero image, in the background; never gates the detail reply. */
    private void queueDetailArt(SongDetail detail, int gen) {
        String url = detail.artUrl();
        boolean hasArt = url != null && !url.isEmpty();
        detailArtTotal.set(hasArt ? 1 : 0);
        if (hasArt) {
            Future.run(executor, () -> fetchDetailArt("art", url, gen));
        }
    }

    private void fetchDetailArt(String slot, String url, int gen) {
        Option<String> uri = service.posterDataUri(url)
                .filter(ignore -> detailGeneration.get() == gen);
        if (uri.isEmpty()) {
            if (detailGeneration.get() == gen) {
                detailArtSkipped.incrementAndGet();
            }
            return;
        }
        detailArtQueue.offer(new PendingDetailArt(slot, uri.get()));
    }

    @KremaCommand
    public SongDetailReply pollSongDetail(int generation) {
        if (detailGeneration.get() > generation) {
            return new SongDetailReply(generation, "superseded", null, null);
        }
        return pendingDetail.take(generation).fold(
                () -> new SongDetailReply(generation, "pending", null, null),
                either -> either.fold(
                        error -> new SongDetailReply(generation,
                                "error", FetchError.uiMessage(error), null),
                        detail -> new SongDetailReply(generation, "done", null, detail)));
    }

    /**
     * The hero-artwork drain: emits one {@code musicDetailArt} event
     * ({@code {slot, dataUri}}) and returns the outstanding count, or −1 when
     * the detail's stream is complete.
     */
    @KremaCommand
    public int pollSongDetailArt() {
        PendingDetailArt pending;
        while ((pending = detailArtQueue.poll()) != null) {
            if (events != null) {
                events.emit("musicDetailArt",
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

    /**
     * Re-arms the posters that failed for the result set on screen, so a Home
     * search row's skipped card gets a second chance without re-running the
     * search or the recommendation. Returns the outstanding count, or −1 when
     * every poster with a URL is already on its card.
     */
    @KremaCommand
    public int refreshGeniusMusicPosters() {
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
    private void setPosterRefs(int gen, java.util.List<Song> songs) {
        java.util.List<PosterRef> refs = new java.util.ArrayList<>();
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (Song song : songs) {
            String url = song.posterUrl();
            String id = song.id();
            if (id != null && !id.isBlank() && url != null && !url.isEmpty() && seen.add(id)) {
                refs.add(new PosterRef(id, url));
            }
        }
        posterFailed.clear();
        posterRefs = java.util.List.copyOf(refs);
        posterRefsGen = gen;
    }

    private void retryPoster(PosterRef ref, int gen) {
        fetchPoster(ref.id(), ref.url(), gen)
                .filter(ignore -> generation.get() == gen)
                .peek(uri -> posterQueue.offer(new PendingPoster(ref.id(), uri)));
    }

    private void resetPosterTracking() {
        posterQueue.clear();
        posterTotal.set(0);
        posterDelivered.set(0);
        posterSkipped.set(0);
        posterFailed.clear();
        posterRefs = java.util.List.of();
        posterRefsGen = -1;
    }

    private void fetchAndOffer(String id, String posterUrl, int gen,
                               java.util.Map<String, String> artwork) {
        Option<String> uri = fetchPoster(id, posterUrl, gen);
        if (uri.isEmpty()) {
            return;
        }
        artwork.put(id, uri.get());
        posterQueue.offer(new PendingPoster(id, uri.get()));
    }

    /** One poster fetch plus the failure bookkeeping a re-arm reads. */
    private Option<String> fetchPoster(String id, String posterUrl, int gen) {
        Option<String> uri = service.posterDataUri(posterUrl)
                .filter(ignore -> generation.get() == gen);
        if (uri.isEmpty()) {
            if (generation.get() == gen) {
                posterSkipped.incrementAndGet();
                posterFailed.add(id);
            }
            return Option.none();
        }
        posterFailed.remove(id);
        return uri;
    }
}
