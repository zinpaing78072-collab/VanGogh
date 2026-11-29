package vangogh.library;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import io.vavr.collection.List;
import io.vavr.control.Either;
import io.vavr.control.Option;
import vangogh.error.FetchError;
import vangogh.storage.ContentForm;
import vangogh.storage.Database;
import vangogh.storage.ItemRepository;
import vangogh.storage.SavedRepository;
import vangogh.storage.UserRepository;
import vangogh.storage.model.NewItem;
import vangogh.storage.model.QueueFilter;
import vangogh.storage.model.SavedEntry;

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

    private static final Gson GSON = new Gson();

    private final Database database;
    private final ItemRepository items;
    private final SavedRepository saved;
    private final long userId;

    /** The app's library: {@code ~/.van-gogh/vangogh.db}, seeded on first run. */
    public LibraryService() {
        this(Database.open(), true);
    }

    /** A library on its own file, for tests; {@code seed} controls sample data. */
    public LibraryService(Path dbPath, boolean seed) {
        this(Database.open(dbPath), seed);
    }

    private LibraryService(Database database, boolean seed) {
        this.database = database;
        this.items = new ItemRepository(database);
        this.saved = new SavedRepository(database);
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
                .map(entries -> entries.map(LibraryService::toItem).toJavaList());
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
                        .flatMap(ok -> saved.setFavorite(savedId, item.favorite(), now)));
    }

    /** Drops the queue row; the shared content row stays for other writers. */
    public Either<FetchError, Boolean> remove(String key) {
        if (key == null || key.isBlank()) {
            return Either.left(new FetchError.BadInput("key", "Cannot remove an item without a key."));
        }
        return saved.queue(userId, QueueFilter.all())
                .flatMap(entries -> entries
                        .find(entry -> key.equals(keyOf(entry)))
                        .map(entry -> saved.remove(entry.savedId()))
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

    private static LibraryItem toItem(SavedEntry entry) {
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
                Instant.ofEpochSecond(entry.savedAt()).toString());
    }

    private static String keyOf(SavedEntry entry) {
        return LibraryItem.key(entry.item().form().wire(), sourceId(entry.item().source()));
    }

    /** The page's key is the provider's own id; storage prefixes it with the provider. */
    private static String source(LibraryItem item) {
        return provider(item.form()) + ":" + item.id();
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
            }
        }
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
