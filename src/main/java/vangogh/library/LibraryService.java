package vangogh.library;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import io.vavr.collection.List;
import io.vavr.control.Either;
import io.vavr.control.Option;
import vangogh.error.FetchError;
import vangogh.storage.CollectionRepository;
import vangogh.storage.ContentForm;
import vangogh.storage.Database;
import vangogh.storage.ItemRepository;
import vangogh.storage.SavedRepository;
import vangogh.storage.UserRepository;
import vangogh.storage.model.Collection;
import vangogh.storage.model.NewItem;
import vangogh.storage.model.Poster;
import vangogh.storage.model.QueueFilter;
import vangogh.storage.model.SavedEntry;

import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Instant;
import java.time.format.DateTimeParseException;

/**
 * My Lists over the shared storage layer: the {@code item} table holds the card
 * metadata, the {@code saved} row is the queue membership with its Favorites
 * flag and want/progress/done status.
 *
 * <p>The page's contract stays {@link LibraryItem} (a flat row keyed by
 * {@code form:id}); this service is the adapter that turns storage rows into
 * that shape and back. Poster bytes and detail JSON are other writers' business
 * — the queue only needs the metadata card plus the artwork URL inside it.
 *
 * <p>Sample data: the first run against an empty queue seeds the classpath
 * library ({@code /library/seed.json}) so the page has real rows immediately.
 * An existing library is never touched.
 */
public final class LibraryService implements AutoCloseable {

    private static final String SEED_RESOURCE = "/library/seed.json";
    private static final String COLLECTION_SEED_RESOURCE = "/library/collections.json";
    private static final String SEED_POSTER_RESOURCE = "/library/seed-posters/";
    private static final String SEED_POSTER_MIME = "image/jpeg";

    /**
     * A card poster is ~35 KB at w342; anything past half a megabyte is a
     * full-size image that belongs to a detail view, not this cache.
     */
    private static final int MAX_POSTER_BYTES = 512 * 1024;

    private static final Gson GSON = new Gson();

    private final Database database;
    private final ItemRepository items;
    private final SavedRepository saved;
    private final CollectionRepository collections;
    private final long userId;

    /** The app's library: {@code ~/.van-gogh/vangogh.db}, seeded on first run. */
    public LibraryService() {
        this(Database.open(), true);
    }

    /** A library on its own file, for tests; {@code seed} controls sample data. */
    public LibraryService(Path dbPath, boolean seed) {
        this(Database.open(dbPath), seed);
    }

    /**
     * The one SQLite connection this process owns. Sibling local-only features
     * (the music index) share it rather than opening a second connection.
     */
    public Database database() {
        return database;
    }

    private LibraryService(Database database, boolean seed) {
        this.database = database;
        this.items = new ItemRepository(database);
        this.saved = new SavedRepository(database);
        this.collections = new CollectionRepository(database);
        this.userId = new UserRepository(database).local()
                .getOrElseThrow(error -> new IllegalStateException(FetchError.uiMessage(error)))
                .id();
        if (seed) {
            seedIfEmpty();
        }
    }

    /** The whole queue, newest save first. Artwork is a separate stream. */
    public Either<FetchError, java.util.List<LibraryItem>> load() {
        return saved.queue(userId, QueueFilter.all())
                .flatMap(entries -> collections.list(userId)
                        .<java.util.List<LibraryItem>>map(shelves -> entries
                                .map(entry -> toItem(entry,
                                        collectionIdsOf(shelves, entry.savedId())))
                                .toJavaList()));
    }

    /** The whole page: the queue plus the shelves that file it. */
    public Either<FetchError, LibrarySnapshot> snapshot() {
        return load().flatMap(items -> collections.list(userId)
                .<LibrarySnapshot>map(shelves ->
                        new LibrarySnapshot(items, shelves.toJavaList())));
    }

    /**
     * Insert or update one saved item. A row that already exists keeps its
     * original {@code saved_at}, so a status or favorite toggle never reorders
     * the queue.
     */
    public Either<FetchError, Boolean> save(LibraryItem item) {
        if (item == null || item.id().isBlank()) {
            return Either.left(new FetchError.BadInput("id", "Cannot save an item without an id."));
        }
        long now = Instant.now().getEpochSecond();
        long savedAt = epochSecond(item.savedAt()).getOrElse(now);
        ContentForm form = ContentForm.fromWire(item.form()).getOrElse(ContentForm.MOVIE);
        return items.upsert(new NewItem(
                        source(item), form, item.title(), metadata(item), now))
                .flatMap(itemId -> saved.saveOrGet(userId, itemId, savedAt))
                .flatMap(savedId -> saved.setStatus(savedId, item.status())
                        .flatMap(ok -> saved.setProgress(savedId, item.progress()))
                        .flatMap(ok -> saved.setNote(savedId, item.note()))
                        .flatMap(ok -> saved.setFavorite(savedId, item.favorite(), now))
                        // Membership exists only for favorites: clearing the
                        // star drops the item out of every shelf.
                        .flatMap(ok -> item.favorite()
                                ? Either.<FetchError, Boolean>right(ok)
                                : collections.clearMemberships(savedId)));
    }

    // ------------------------------------------------------------ collections

    /** Creates (blank draft id) or updates one collection. */
    public Either<FetchError, Long> saveCollection(CollectionDraft draft, long now) {
        if (draft == null) {
            return Either.left(new FetchError.BadInput("collection", "No collection to save."));
        }
        java.util.OptionalLong stored = draft.storedId();
        if (stored.isEmpty()) {
            return collections.create(userId, draft.name(), draft.accent(), draft.blurb(), now);
        }
        return collections.update(userId, stored.getAsLong(), draft.name(), draft.accent(),
                        draft.blurb())
                .map(ok -> stored.getAsLong());
    }

    /** Deletes the shelf; its members stay saved and become unfiled. */
    public Either<FetchError, Boolean> deleteCollection(long id) {
        return collections.delete(id);
    }

    /** Files one saved item into a collection, or takes it out again. */
    public Either<FetchError, Boolean> setCollectionMember(long collectionId, String key,
                                                           boolean member, long now) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("key", "No item to file."));
        }
        return saved.queue(userId, QueueFilter.all())
                .flatMap(entries -> entries
                        .find(entry -> key.equals(keyOf(entry)))
                        .map(entry -> entry.favorite()
                                ? (member
                                        ? collections.addMember(collectionId, entry.savedId(), now)
                                        : collections.removeMember(collectionId, entry.savedId()))
                                : Either.<FetchError, Boolean>left(new FetchError.BadInput("key",
                                        "Only favorites can join a collection.")))
                        .getOrElse(Either.left(new FetchError.BadInput("key",
                                "That item is not in My Lists."))));
    }

    /**
     * Drops the queue row and its cached artwork; the shared content row stays
     * for other writers (search history, another user). Clearing the poster is
     * best-effort: a cache miss is never a reason to fail a removal.
     */
    public Either<FetchError, Boolean> remove(String key) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("key", "Cannot remove an item without a key."));
        }
        return saved.queue(userId, QueueFilter.all())
                .flatMap(entries -> entries
                        .find(entry -> key.equals(keyOf(entry)))
                        .map(entry -> saved.remove(entry.savedId())
                                .peek(removed -> {
                                    if (removed) {
                                        items.clearPoster(entry.item().id());
                                    }
                                }))
                        .getOrElse(Either.right(false)));
    }

    // ---------------------------------------------------------------- posters

    /** The cached poster for one saved item, if the artwork stream stored one. */
    public Either<FetchError, Option<Poster>> poster(String form, String sourceId) {
        return items.bySource(source(form, sourceId))
                .flatMap(stored -> stored
                        .map(item -> items.poster(item.id()))
                        .getOrElse(Either.right(Option.none())));
    }

    /**
     * Caches one fetched poster for a saved item. Empty or oversize artwork is
     * left uncached: the page still receives it for this session.
     */
    public Either<FetchError, Boolean> cachePoster(String form, String sourceId,
                                                   byte[] bytes, String mime) {
        if (bytes == null || bytes.length == 0 || bytes.length > MAX_POSTER_BYTES) {
            return Either.right(false);
        }
        return items.bySource(source(form, sourceId))
                .flatMap(stored -> stored
                        .map(item -> items.writePoster(item.id(), bytes, mime))
                        .getOrElse(Either.right(false)));
    }

    /** True when the queue has no rows (the seed only runs then). */
    public boolean isEmpty() {
        return saved.queue(userId, QueueFilter.all())
                .getOrElse(List.empty())
                .isEmpty();
    }

    @Override
    public void close() {
        database.close();
    }

    // ---------------------------------------------------------------- mapping

    private static LibraryItem toItem(SavedEntry entry, java.util.List<Long> collectionIds) {
        JsonObject card = card(entry.item().metadata());
        return new LibraryItem(
                sourceId(entry.item().source()),
                entry.item().form().wire(),
                entry.item().title(),
                text(card, "creator"),
                number(card, "year"),
                text(card, "meta"),
                text(card, "rating"),
                text(card, "poster_url"),
                text(card, "overview"),
                // The saved row is the queue membership: every row is in My Lists.
                true,
                entry.favorite(),
                entry.status(),
                entry.progress(),
                entry.note() == null ? "" : entry.note(),
                Instant.ofEpochSecond(entry.savedAt()).toString(),
                collectionIds);
    }

    /** Which shelves hold one saved row, in the shelves' own order. */
    private static java.util.List<Long> collectionIdsOf(List<Collection> shelves,
                                                        long savedId) {
        return shelves.map(shelf -> shelf.memberIds().contains(savedId) ? shelf.id() : -1L)
                .filter(id -> id >= 0)
                .toJavaList();
    }

    private static String keyOf(SavedEntry entry) {
        return LibraryItem.key(entry.item().form().wire(), sourceId(entry.item().source()));
    }

    /** The page's key is the provider's own id; storage prefixes it with the provider. */
    private static String source(LibraryItem item) {
        return provider(item.form()) + ":" + item.id();
    }

    /** The same storage key from the two fields the artwork stream carries. */
    private static String source(String form, String sourceId) {
        return provider(form) + ":" + (sourceId == null ? "" : sourceId.trim());
    }

    private static String sourceId(String source) {
        int colon = source == null ? -1 : source.indexOf(':');
        return colon < 0 ? (source == null ? "" : source) : source.substring(colon + 1);
    }

    private static String provider(String form) {
        return switch (form) {
            case "music" -> "genius";
            case "book" -> "openlibrary";
            case "game" -> "thegamesdb";
            default -> "tmdb";
        };
    }

    private static String metadata(LibraryItem item) {
        JsonObject json = new JsonObject();
        json.addProperty("creator", item.creator());
        json.addProperty("year", item.year());
        json.addProperty("meta", item.meta());
        json.addProperty("rating", item.rating());
        json.addProperty("overview", item.overview());
        json.addProperty("poster_url", item.artUrl());
        return json.toString();
    }

    private static JsonObject card(String metadata) {
        if (metadata == null || metadata.isBlank()) {
            return new JsonObject();
        }
        try {
            return JsonParser.parseString(metadata).getAsJsonObject();
        } catch (RuntimeException malformed) {
            return new JsonObject();
        }
    }

    private static String text(JsonObject card, String field) {
        try {
            return card.has(field) && !card.get(field).isJsonNull()
                    ? card.get(field).getAsString()
                    : "";
        } catch (RuntimeException notAString) {
            return "";
        }
    }

    private static int number(JsonObject card, String field) {
        try {
            return card.has(field) && !card.get(field).isJsonNull()
                    ? card.get(field).getAsInt()
                    : 0;
        } catch (RuntimeException notANumber) {
            return 0;
        }
    }

    private static Option<Long> epochSecond(String iso) {
        if (iso == null || iso.isBlank()) {
            return Option.none();
        }
        try {
            return Option.some(Instant.parse(iso).getEpochSecond());
        } catch (DateTimeParseException unparseable) {
            return Option.none();
        }
    }

    // ------------------------------------------------------------------ seed

    private void seedIfEmpty() {
        if (!isEmpty()) {
            return;
        }
        LibraryItem[] seed = readSeed();
        if (seed == null) {
            return;
        }
        for (LibraryItem item : seed) {
            if (item != null && !item.id().isBlank()) {
                save(item);
                seedPoster(item);
            }
        }
        seedCollections();
    }

    /**
     * Writes the bundled card poster for one seed row, when the resource ships.
     * The file name is the storage source with {@code :} replaced by {@code -},
     * so adding a sample poster is a file drop, not a manifest edit. A missing
     * file is the normal case for rows that only have a network URL.
     */
    private void seedPoster(LibraryItem item) {
        byte[] bytes = readResource(SEED_POSTER_RESOURCE
                + source(item).replace(':', '-') + ".jpg");
        if (bytes == null || bytes.length == 0 || bytes.length > MAX_POSTER_BYTES) {
            return;
        }
        items.bySource(source(item))
                .peek(stored -> stored.peek(row ->
                        items.writePoster(row.id(), bytes, SEED_POSTER_MIME)));
    }

    /** Classpath read as a value: a missing sample asset is never a startup error. */
    private static byte[] readResource(String resource) {
        try (InputStream stream = LibraryService.class.getResourceAsStream(resource)) {
            return stream == null ? null : stream.readAllBytes();
        } catch (IOException unreadable) {
            return null;
        }
    }

    /**
     * Files a few of the sample favorites into the sample shelves, so a first
     * run opens on a populated Favorites screen instead of four empty lanes.
     * Only runs on an empty library; a second run never resurrects anything.
     */
    private void seedCollections() {
        if (!collections.list(userId).getOrElse(List.empty()).isEmpty()) {
            return;
        }
        SeedCollection[] shelves = readCollectionSeed();
        if (shelves == null) {
            return;
        }
        long now = Instant.now().getEpochSecond();
        java.util.List<SavedEntry> queue = saved.queue(userId, QueueFilter.all())
                .getOrElse(List.empty())
                .toJavaList();
        for (SeedCollection shelf : shelves) {
            if (shelf == null || shelf.name() == null) {
                continue;
            }
            long id = collections.create(userId, shelf.name(), shelf.accent(), shelf.blurb(), now)
                    .getOrElse(() -> -1L);
            if (id < 0) {
                continue;
            }
            for (String key : shelf.items() == null ? java.util.List.<String>of() : shelf.items()) {
                queue.stream()
                        .filter(entry -> key.equals(keyOf(entry)))
                        .findFirst()
                        .ifPresent(entry -> collections.addMember(id, entry.savedId(), now));
            }
        }
    }

    private static SeedCollection[] readCollectionSeed() {
        try (InputStream stream = LibraryService.class.getResourceAsStream(COLLECTION_SEED_RESOURCE)) {
            if (stream == null) {
                return null;
            }
            try (InputStreamReader reader = new InputStreamReader(stream, StandardCharsets.UTF_8)) {
                return GSON.fromJson(reader, SeedCollection[].class);
            }
        } catch (Exception unreadable) {
            throw new IllegalStateException(
                    "Could not read the Favorites sample shelves: " + unreadable.getMessage(),
                    unreadable);
        }
    }

    /** One row of {@code /library/collections.json}. */
    private record SeedCollection(String name, String accent, String blurb,
                                  java.util.List<String> items) {
    }

    private static LibraryItem[] readSeed() {
        try (InputStream stream = LibraryService.class.getResourceAsStream(SEED_RESOURCE)) {
            if (stream == null) {
                return null;
            }
            try (InputStreamReader reader = new InputStreamReader(stream, StandardCharsets.UTF_8)) {
                return GSON.fromJson(reader, LibraryItem[].class);
            }
        } catch (Exception unreadable) {
            throw new IllegalStateException(
                    "Could not read the My Lists sample data: " + unreadable.getMessage(), unreadable);
        }
    }
}
