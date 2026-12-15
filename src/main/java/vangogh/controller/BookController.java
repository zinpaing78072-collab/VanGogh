package vangogh.controller;

import build.krema.core.KremaCommand;
import build.krema.core.event.EventEmitter;
import io.vavr.collection.List;
import io.vavr.concurrent.Future;
import io.vavr.control.Either;
import io.vavr.control.Option;
import io.vavr.control.Try;
import vangogh.book.Book;
import vangogh.book.BookDetail;
import vangogh.book.OpenLibraryBookService;
import vangogh.cache.TrendingCache;
import vangogh.error.FetchError;
import vangogh.llm.Form;
import vangogh.recommend.PickResolver;
import vangogh.recommend.RecommendationService;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * The book domain's IPC handler, following the movie/game drain contract
 * exactly: {@code requestBooks} kicks off the Open Library fetch on the IO
 * pool and returns the request's generation at once; {@code pollBookData} is
 * the synchronous UI-thread data drain (Windows Krema engine.eval
 * constraint); covers prefetch on the IO pool and deliver through
 * {@code pollBookCovers}, which emits {@code "bookCover"} events on the UI
 * thread and returns −1 when nothing is pending.
 */
public class BookController {

    private static final int IO_THREADS = 6;

    private volatile EventEmitter events;
    private final OpenLibraryBookService service;
    private final ExecutorService executor;
    private final PickResolver<Book> resolver;
    private final RecommendationService recommendations;
    private final TrendingCache cache;

    private final AtomicInteger generation = new AtomicInteger();

    private record PendingCover(String workKey, String dataUri) {}

    private final ConcurrentLinkedQueue<PendingCover> coverQueue = new ConcurrentLinkedQueue<>();
    private final AtomicInteger coverTotal = new AtomicInteger();
    private final AtomicInteger coverDelivered = new AtomicInteger();
    private final AtomicInteger coverSkipped = new AtomicInteger();

    /**
     * The current result set's cover sources, so a re-arm can retry exactly
     * the images that failed. Cleared by the next request.
     */
    private record CoverRef(String workKey, String url) {}

    private final java.util.Set<String> coverFailed = ConcurrentHashMap.newKeySet();
    private volatile int coverRefsGen = -1;
    private volatile java.util.List<CoverRef> coverRefs = java.util.List.of();

    /** One-slot handoff for the latest completed fetch (written by the IO pool, drained on the UI thread). */
    private final LatestResult<Either<FetchError, java.util.List<Book>>> pendingData = new LatestResult<>();

    /** The reply the data drain hands the page (Gson-serialized; null fields omitted). */
    public record BookDataReply(int generation, String status, String error, java.util.List<Book> items) {}

    // ------------------------------------------------------------ detail

    /** One-slot handoff for the latest completed detail fetch. */
    private final LatestResult<Either<FetchError, BookDetail>> pendingDetail = new LatestResult<>();

    private record ArtRef(String slot, String url) {}

    private record PendingArt(String slot, String dataUri) {}

    private final AtomicInteger detailGeneration = new AtomicInteger();

    private final ConcurrentLinkedQueue<PendingArt> detailArtQueue = new ConcurrentLinkedQueue<>();
    private final AtomicInteger detailArtTotal = new AtomicInteger();
    private final AtomicInteger detailArtDelivered = new AtomicInteger();
    private final AtomicInteger detailArtSkipped = new AtomicInteger();

    /** The detail drain's reply; artwork arrives separately as bookDetailArt events. */
    public record BookDetailReply(int generation, String status, String error, BookDetail detail) {}

    public BookController() {
        this(TrendingCache.disabled());
    }

    /** The app's controller: trending snapshots persist under {@code ~/.van-gogh/trending}. */
    public BookController(TrendingCache cache) {
        this(new OpenLibraryBookService(), newIoPool(), null, cache);
    }

    /** Package-private constructor used by tests. */
    BookController(OpenLibraryBookService service) {
        this(service, newIoPool(), null, TrendingCache.disabled());
    }

    /** Package-private seam: lets a test inject the pool it will shut down. */
    BookController(OpenLibraryBookService service, ExecutorService executor) {
        this(service, executor, null, TrendingCache.disabled());
    }

    /** Package-private seam: tests inject the engine and its stubbed model call. */
    BookController(OpenLibraryBookService service, ExecutorService executor,
                   RecommendationService recommendations) {
        this(service, executor, recommendations, TrendingCache.disabled());
    }

    /** Package-private seam: tests inject the engine, its model call and the cache. */
    BookController(OpenLibraryBookService service, ExecutorService executor,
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
     * Kicks off the Open Library fetch on the IO pool and returns the
     * request's generation immediately — never blocks on network I/O.
     *
     * <p>{@code refresh=false} serves the last trending snapshot when there is
     * one; {@code refresh=true} bypasses it and overwrites it on success. A
     * search or recommendation never reads or writes the snapshot.
     */
    @KremaCommand
    public int requestBooks(String kind, String query, boolean refresh) {
        int gen = generation.incrementAndGet();
        resetCoverTracking();
        pendingData.clear();
        boolean trending = isTrending(kind, query);

        Future.of(executor, () -> loadBooks(kind, query, trending, refresh))
                .onComplete(result -> deliverData(gen, trending, result));
        return gen;
    }

    /** The same branch {@link #fetchBooks} takes: only that path is cacheable. */
    private static boolean isTrending(String kind, String query) {
        if ("recommend".equalsIgnoreCase(kind)) {
            return false;
        }
        return !"search".equalsIgnoreCase(kind) || query == null || query.trim().isEmpty();
    }

    private record Loaded(Either<FetchError, java.util.List<Book>> data,
                          Option<java.util.Map<String, String>> artwork) {}

    private Loaded loadBooks(String kind, String query, boolean trending, boolean refresh) {
        if (trending && !refresh) {
            Option<TrendingCache.Snapshot<Book>> cached = cache.read("book", Book.class);
            if (cached.isDefined()) {
                TrendingCache.Snapshot<Book> snapshot = cached.get();
                return new Loaded(Either.right(snapshot.items()), Option.some(snapshot.artwork()));
            }
        }
        return new Loaded(fetchBooks(kind, query), Option.none());
    }

    private Either<FetchError, java.util.List<Book>> fetchBooks(String kind, String query) {
        if ("recommend".equalsIgnoreCase(kind)) {
            return recommendations.recommend(Form.BOOK, query, resolver)
                    .map(books -> List.ofAll(books)
                            .distinctBy(Book::workKey)
                            .toJavaList());
        }
        return "search".equalsIgnoreCase(kind)
                ? service.searchBooks(query)
                : service.fetchTrending();
    }

    /**
     * Runs on the IO pool: joins the fetch result, fans out cover prefetch,
     * and parks the outcome for the {@code pollBookData} drain. Stale
     * completions (a newer request superseded this one) are dropped.
     *
     * <p>A snapshot hit skips the network entirely: its stored artwork is queued
     * for the same cover drain, so the page sees one delivery path either way.
     */
    private void deliverData(int gen, boolean trending, Try<Loaded> result) {
        if (generation.get() != gen) {
            return;
        }
        Loaded loaded = result.isFailure()
                ? new Loaded(
                        Either.left(new FetchError.Transport("OpenLibrary request", result.getCause())),
                        Option.none())
                : result.get();
        Either<FetchError, java.util.List<Book>> either = loaded.data();
        java.util.List<Book> books = either.isRight() ? either.get() : java.util.List.of();
        // Remember this request's cover sources before the data drain runs, so
        // a re-arm after the drain can retry only the images that failed.
        setCoverRefs(gen, books);

        if (loaded.artwork().isDefined()) {
            java.util.Map<String, String> artwork = loaded.artwork().get();
            coverTotal.set(artwork.size());
            artwork.forEach((id, dataUri) ->
                    coverQueue.offer(new PendingCover(id, dataUri)));
            pendingData.park(gen, either);
            return;
        }

        List<Book> coverable = List.ofAll(books)
                .filter(b -> b.coverUrl() != null && !b.coverUrl().isEmpty());
        java.util.Map<String, String> artwork = new ConcurrentHashMap<>();

        // Total is set BEFORE the data drain can hand the page this request's
        // items, so a pollBookCovers issued after render never observes a
        // stale count.
        coverTotal.set(coverable.size());
        Future.traverse(executor, coverable, book ->
                Future.run(executor, () -> fetchAndOffer(book.workKey(), book.coverUrl(), gen, artwork)))
                .onComplete(ignore -> writeSnapshot(gen, trending, either, books, artwork));

        // Set last: the drain hands the page items only after the cover
        // bookkeeping above is in place. park() drops the result if a newer
        // request took over while this one was computing.
        pendingData.park(gen, either);
    }

    /** One write, after every cover fetch has settled; only the newest generation writes. */
    private void writeSnapshot(int gen, boolean trending,
                               Either<FetchError, java.util.List<Book>> either,
                               java.util.List<Book> books,
                               java.util.Map<String, String> artwork) {
        if (!trending || generation.get() != gen || either.isLeft() || books.isEmpty()) {
            return;
        }
        cache.write("book", books, artwork);
    }

    /**
     * The data drain: returns the latest completed fetch for the page's own
     * generation, or a pending/superseded marker. Synchronous on the UI thread,
     * so the reply's engine.eval always fires (Windows Krema constraint).
     */
    @KremaCommand
    public BookDataReply pollBookData(int generation) {
        // A newer request owns the grid; this poller must stop quietly rather
        // than accept whatever happens to be parked.
        if (this.generation.get() > generation) {
            return new BookDataReply(generation, "superseded", null, null);
        }
        return pendingData.take(generation).fold(
                () -> new BookDataReply(generation, "pending", null, null),
                either -> either.fold(
                        error -> new BookDataReply(
                                generation, "error", FetchError.uiMessage(error), null),
                        books -> new BookDataReply(generation, "done", null, books)));
    }

    @KremaCommand
    public int pollBookCovers() {
        PendingCover pending;
        while ((pending = coverQueue.poll()) != null) {
            if (events != null) {
                events.emit("bookCover", Map.of("id", pending.workKey(), "dataUri", pending.dataUri()));
            }
            coverDelivered.incrementAndGet();
        }
        int outstanding = coverTotal.get() - coverDelivered.get() - coverSkipped.get();
        if (coverQueue.isEmpty() && outstanding <= 0) {
            return -1;
        }
        return Math.max(outstanding, 0);
    }

    /**
     * Re-arms the covers that failed for the result set on screen, so a Home
     * search row's skipped card gets a second chance without re-running the
     * search or the recommendation. Returns the outstanding count, or −1 when
     * every cover with a URL is already on its card.
     */
    @KremaCommand
    public int refreshBookCovers() {
        int gen = generation.get();
        if (coverRefsGen != gen) {
            return -1;
        }
        int outstanding = coverTotal.get() - coverDelivered.get() - coverSkipped.get();
        if (outstanding > 0) {
            return outstanding; // the first stream is still landing
        }
        java.util.List<CoverRef> retry = new java.util.ArrayList<>();
        for (CoverRef ref : coverRefs) {
            if (coverFailed.remove(ref.workKey())) {
                retry.add(ref);
            }
        }
        if (retry.isEmpty()) {
            return -1;
        }
        coverTotal.addAndGet(retry.size());
        for (CoverRef ref : retry) {
            executor.submit(() -> retryCover(ref, gen));
        }
        return retry.size();
    }

    /** Remembers the result set's cover sources, replacing the previous set's. */
    private void setCoverRefs(int gen, java.util.List<Book> books) {
        java.util.List<CoverRef> refs = new java.util.ArrayList<>();
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (Book book : books) {
            String url = book.coverUrl();
            String key = book.workKey();
            if (key != null && !key.isBlank() && url != null && !url.isEmpty() && seen.add(key)) {
                refs.add(new CoverRef(key, url));
            }
        }
        coverFailed.clear();
        coverRefs = java.util.List.copyOf(refs);
        coverRefsGen = gen;
    }

    private void retryCover(CoverRef ref, int gen) {
        fetchCover(ref.workKey(), ref.url(), gen)
                .filter(ignore -> generation.get() == gen)
                .peek(uri -> coverQueue.offer(new PendingCover(ref.workKey(), uri)));
    }

    /** Clears the cover bookkeeping for a fresh render (UI-thread only). */
    private void resetCoverTracking() {
        coverQueue.clear();
        coverTotal.set(0);
        coverDelivered.set(0);
        coverSkipped.set(0);
        coverFailed.clear();
        coverRefs = java.util.List.of();
        coverRefsGen = -1;
    }

    // -------------------------------------------------------------- detail

    /**
     * Kicks off the book-detail fetch and returns its generation at once (the
     * UI thread never blocks on network I/O). The page polls
     * {@link #pollBookDetail(int)} until the detail or an error arrives, then
     * {@link #pollBookDetailArt()} for the streamed artwork.
     *
     * <p>Its own generation counter means opening a book cannot supersede the
     * grid request (or its cover stream) and vice versa.
     */
    @KremaCommand
    public int requestBookDetail(String workKey) {
        int gen = detailGeneration.incrementAndGet();
        pendingDetail.clear();
        resetDetailArt();

        Future.of(executor, () -> service.bookDetail(workKey))
                .onComplete(result -> deliverDetail(gen, result));
        return gen;
    }

    /**
     * Fans out the artwork fetches. The total is set before the detail drain
     * can hand the page this request, so a poll issued right after render
     * never sees a stale count.
     */
    private void queueDetailArt(BookDetail detail, int gen) {
        java.util.List<ArtRef> refs = new java.util.ArrayList<>();
        addArtRef(refs, "cover", detail.coverUrl());
        addArtRef(refs, "author", detail.author().photoUrl());
        java.util.List<BookDetail.Edition> editions = detail.editions();
        for (int i = 0; i < editions.size(); i++) {
            addArtRef(refs, "edition:" + i, editions.get(i).coverUrl());
        }
        for (Book similar : detail.similar()) {
            addArtRef(refs, "similar:" + similar.workKey(), similar.coverUrl());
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

    private void deliverDetail(int gen, Try<Either<FetchError, BookDetail>> result) {
        if (detailGeneration.get() != gen) {
            return;
        }
        Either<FetchError, BookDetail> either = result.isFailure()
                ? Either.left(new FetchError.Transport("OpenLibrary work", result.getCause()))
                : result.get();

        either.peek(detail -> queueDetailArt(detail, gen));
        pendingDetail.park(gen, either);
    }

    /**
     * The detail drain: the latest completed fetch for the page's generation,
     * or a pending/superseded marker. Synchronous on the UI thread.
     */
    @KremaCommand
    public BookDetailReply pollBookDetail(int generation) {
        if (detailGeneration.get() > generation) {
            return new BookDetailReply(generation, "superseded", null, null);
        }
        return pendingDetail.take(generation).fold(
                () -> new BookDetailReply(generation, "pending", null, null),
                either -> either.fold(
                        error -> new BookDetailReply(
                                generation, "error", FetchError.uiMessage(error), null),
                        detail -> new BookDetailReply(generation, "done", null, detail)));
    }

    /**
     * The artwork drain: emits one {@code bookDetailArt} event per queued
     * image ({@code {slot, dataUri}}) and returns the outstanding count, or −1
     * when the stream for this detail is complete.
     */
    @KremaCommand
    public int pollBookDetailArt() {
        PendingArt pending;
        while ((pending = detailArtQueue.poll()) != null) {
            if (events != null) {
                events.emit("bookDetailArt",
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

    private void fetchAndOffer(String workKey, String coverUrl, int gen,
                               java.util.Map<String, String> artwork) {
        Option<String> uri = fetchCover(workKey, coverUrl, gen);
        if (uri.isEmpty()) {
            return;
        }
        artwork.put(workKey, uri.get());
        coverQueue.offer(new PendingCover(workKey, uri.get()));
    }

    /** One cover fetch plus the failure bookkeeping a re-arm reads. */
    private Option<String> fetchCover(String workKey, String coverUrl, int gen) {
        Option<String> uri = service.coverDataUri(coverUrl)
                .filter(ignore -> generation.get() == gen);
        if (uri.isEmpty()) {
            if (generation.get() == gen) {
                coverSkipped.incrementAndGet();
                coverFailed.add(workKey);
            }
            return Option.none();
        }
        coverFailed.remove(workKey);
        return uri;
    }
}
