package vangogh.storage;

import io.vavr.collection.List;
import io.vavr.control.Either;
import org.jooq.Record;
import vangogh.error.FetchError;
import vangogh.storage.model.Collection;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

import static vangogh.db.Tables.COLLECTION;
import static vangogh.db.Tables.COLLECTION_ITEM;

/**
 * Collections — the named shelves Favorites is filed into.
 *
 * <p>Membership is many-to-many ({@code collection_item}), so an item can hang
 * in several collections and "Unfiled" means "in none". Deleting a collection
 * or a favorite cascades its membership rows; the repositories never have to
 * clean up by hand.
 *
 * <p>A name is unique per user, so a rename or create that collides returns
 * {@link FetchError.BadInput} with a message the page can show inline.
 */
public final class CollectionRepository {

    public static final Set<String> ACCENTS = Set.of("pink", "violet", "cyan", "lime");
    public static final int NAME_LIMIT = 60;

    private final Database database;

    public CollectionRepository(Database database) {
        this.database = database;
    }

    /** Every collection in creation order, each with its member saved ids. */
    public Either<FetchError, List<Collection>> list(long userId) {
        return Database.attempt("collection.list", () -> database.read(context -> {
            Map<Long, java.util.List<Long>> members = new LinkedHashMap<>();
            context.select(COLLECTION_ITEM.COLLECTION_ID, COLLECTION_ITEM.SAVED_ID)
                    .from(COLLECTION_ITEM)
                    .join(COLLECTION).on(COLLECTION.ID.eq(COLLECTION_ITEM.COLLECTION_ID))
                    .where(COLLECTION.USER_ID.eq((int) userId))
                    .orderBy(COLLECTION_ITEM.ADDED_AT.asc(), COLLECTION_ITEM.ID.asc())
                    .fetch()
                    .forEach(row -> {
                        int collectionId = row.get(COLLECTION_ITEM.COLLECTION_ID);
                        int savedId = row.get(COLLECTION_ITEM.SAVED_ID);
                        members
                                .computeIfAbsent((long) collectionId,
                                        ignored -> new java.util.ArrayList<>())
                                .add((long) savedId);
                    });

            return List.ofAll(context.select(
                                    COLLECTION.ID, COLLECTION.USER_ID, COLLECTION.NAME,
                                    COLLECTION.ACCENT, COLLECTION.BLURB, COLLECTION.POSITION,
                                    COLLECTION.CREATED_AT)
                            .from(COLLECTION)
                            .where(COLLECTION.USER_ID.eq((int) userId))
                            .orderBy(COLLECTION.POSITION.asc(), COLLECTION.CREATED_AT.asc(),
                                    COLLECTION.ID.asc())
                            .fetch())
                    .map(row -> toCollection(row, members.getOrDefault(
                            (long) row.get(COLLECTION.ID), java.util.List.of())));
        }));
    }

    /** Creates a collection and returns its id; a taken name is a left. */
    public Either<FetchError, Long> create(long userId, String name, String accent, String blurb,
                                           long now) {
        Either<FetchError, String> cleanName = cleanName(name);
        if (cleanName.isLeft()) {
            return Either.left(cleanName.getLeft());
        }
        if (!ACCENTS.contains(accent)) {
            return Either.left(new FetchError.BadInput("accent", "Unknown collection colour."));
        }
        try {
            long id = database.write(context -> {
                Integer taken = context.selectCount()
                        .from(COLLECTION)
                        .where(COLLECTION.USER_ID.eq((int) userId))
                        .and(COLLECTION.NAME.eq(cleanName.get()))
                        .fetchOne(0, Integer.class);
                if (taken != null && taken > 0) {
                    throw new DuplicateName();
                }
                Integer position = context.select(org.jooq.impl.DSL.max(COLLECTION.POSITION))
                        .from(COLLECTION)
                        .where(COLLECTION.USER_ID.eq((int) userId))
                        .fetchOne(0, Integer.class);
                context.insertInto(COLLECTION)
                        .set(COLLECTION.USER_ID, (int) userId)
                        .set(COLLECTION.NAME, cleanName.get())
                        .set(COLLECTION.ACCENT, accent)
                        .set(COLLECTION.BLURB, blurb == null ? "" : blurb.trim())
                        .set(COLLECTION.POSITION, position == null ? 0 : position + 1)
                        .set(COLLECTION.CREATED_AT, (int) now)
                        .execute();
                Integer inserted = context.select(COLLECTION.ID)
                        .from(COLLECTION)
                        .where(COLLECTION.USER_ID.eq((int) userId))
                        .and(COLLECTION.NAME.eq(cleanName.get()))
                        .fetchOne(COLLECTION.ID);
                if (inserted == null) {
                    throw new IllegalStateException("collection row missing after insert");
                }
                return (long) inserted;
            });
            return Either.right(id);
        } catch (DuplicateName duplicate) {
            return Either.left(takenName());
        } catch (RuntimeException error) {
            return Either.left(new FetchError.Storage("collection.create", error));
        }
    }

    /** Renames or recolours one collection; a taken name is a left. */
    public Either<FetchError, Boolean> update(long userId, long id, String name, String accent,
                                              String blurb) {
        Either<FetchError, String> cleanName = cleanName(name);
        if (cleanName.isLeft()) {
            return Either.left(cleanName.getLeft());
        }
        if (!ACCENTS.contains(accent)) {
            return Either.left(new FetchError.BadInput("accent", "Unknown collection colour."));
        }
        try {
            return Either.right(database.write(context -> {
                Integer taken = context.selectCount()
                        .from(COLLECTION)
                        .where(COLLECTION.USER_ID.eq((int) userId))
                        .and(COLLECTION.NAME.eq(cleanName.get()))
                        .and(COLLECTION.ID.ne((int) id))
                        .fetchOne(0, Integer.class);
                if (taken != null && taken > 0) {
                    throw new DuplicateName();
                }
                return context.update(COLLECTION)
                        .set(COLLECTION.NAME, cleanName.get())
                        .set(COLLECTION.ACCENT, accent)
                        .set(COLLECTION.BLURB, blurb == null ? "" : blurb.trim())
                        .where(COLLECTION.ID.eq((int) id))
                        .execute() > 0;
            }));
        } catch (DuplicateName duplicate) {
            return Either.left(takenName());
        } catch (RuntimeException error) {
            return Either.left(new FetchError.Storage("collection.update", error));
        }
    }

    /** Deletes the shelf; its members stay saved and become unfiled. */
    public Either<FetchError, Boolean> delete(long id) {
        return Database.attempt("collection.delete", () -> database.write(context ->
                context.deleteFrom(COLLECTION)
                        .where(COLLECTION.ID.eq((int) id))
                        .execute() > 0));
    }

    /** Adds one saved row to a collection; a repeat add is a no-op. */
    public Either<FetchError, Boolean> addMember(long collectionId, long savedId, long now) {
        return Database.attempt("collection.addMember", () -> database.write(context ->
                context.insertInto(COLLECTION_ITEM)
                        .set(COLLECTION_ITEM.COLLECTION_ID, (int) collectionId)
                        .set(COLLECTION_ITEM.SAVED_ID, (int) savedId)
                        .set(COLLECTION_ITEM.POSITION, 0)
                        .set(COLLECTION_ITEM.ADDED_AT, (int) now)
                        .onConflict(COLLECTION_ITEM.COLLECTION_ID, COLLECTION_ITEM.SAVED_ID)
                        .doNothing()
                        .execute() > 0));
    }

    public Either<FetchError, Boolean> removeMember(long collectionId, long savedId) {
        return Database.attempt("collection.removeMember", () -> database.write(context ->
                context.deleteFrom(COLLECTION_ITEM)
                        .where(COLLECTION_ITEM.COLLECTION_ID.eq((int) collectionId))
                        .and(COLLECTION_ITEM.SAVED_ID.eq((int) savedId))
                        .execute() > 0));
    }

    /**
     * Clears every membership for one saved row. Called when a favorite is
     * un-starred: collection membership only exists for favorites, so the star
     * is the door and the shelves follow it.
     */
    public Either<FetchError, Boolean> clearMemberships(long savedId) {
        return Database.attempt("collection.clearMemberships", () -> database.write(context ->
                context.deleteFrom(COLLECTION_ITEM)
                        .where(COLLECTION_ITEM.SAVED_ID.eq((int) savedId))
                        .execute() > 0));
    }

    // ------------------------------------------------------------------ rows

    private static Collection toCollection(Record row, java.util.List<Long> memberIds) {
        String blurb = row.get(COLLECTION.BLURB);
        return new Collection(
                (long) row.get(COLLECTION.ID),
                (long) row.get(COLLECTION.USER_ID),
                row.get(COLLECTION.NAME),
                row.get(COLLECTION.ACCENT),
                blurb == null ? "" : blurb,
                (long) row.get(COLLECTION.POSITION),
                (long) row.get(COLLECTION.CREATED_AT),
                java.util.List.copyOf(memberIds));
    }

    private static Either<FetchError, String> cleanName(String name) {
        String clean = name == null ? "" : name.trim();
        if (clean.isEmpty()) {
            return Either.left(new FetchError.BadInput("name", "A collection needs a name."));
        }
        if (clean.length() > NAME_LIMIT) {
            return Either.left(new FetchError.BadInput("name",
                    "Keep the name under " + NAME_LIMIT + " characters."));
        }
        return Either.right(clean);
    }

    private static FetchError.BadInput takenName() {
        return new FetchError.BadInput("name", "That name is already taken.");
    }

    /** Internal signal: the name collided inside the write transaction. */
    private static final class DuplicateName extends RuntimeException {
        DuplicateName() {
            super(null, null, false, false);
        }
    }
}
