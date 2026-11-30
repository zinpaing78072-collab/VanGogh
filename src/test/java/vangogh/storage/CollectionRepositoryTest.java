package vangogh.storage;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.error.FetchError;
import vangogh.storage.model.Collection;

import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Collections are the shelves Favorites is filed into. Membership is
 * many-to-many, so one saved row can sit in several shelves; deleting either
 * side removes the join rows through the schema's cascades.
 */
class CollectionRepositoryTest {

    @TempDir
    Path temp;

    private Database database;
    private CollectionRepository collections;
    private SavedRepository saved;
    private long firstSaved;
    private long secondSaved;

    @BeforeEach
    void setUp() {
        database = Database.open(temp.resolve("collections.db"));
        collections = new CollectionRepository(database);
        saved = new SavedRepository(database);
        ItemRepository items = new ItemRepository(database);
        long first = items.upsert(TestData.item("tmdb:1", ContentForm.MOVIE, "Heat")).get();
        long second = items.upsert(TestData.item("tmdb:2", ContentForm.MOVIE, "Ronin")).get();
        firstSaved = saved.saveOrGet(1L, first, TestData.NOW).get();
        secondSaved = saved.saveOrGet(1L, second, TestData.NOW).get();
    }

    @AfterEach
    void tearDown() {
        database.close();
    }

    @Test
    void aCreatedCollectionComesBackWithItsMembers() {
        long id = collections.create(1L, "Neon Noir", "pink", "Rain and chrome.", TestData.NOW).get();
        collections.addMember(id, firstSaved, TestData.NOW + 1).get();
        collections.addMember(id, secondSaved, TestData.NOW + 2).get();

        io.vavr.collection.List<Collection> shelves = collections.list(1L).get();

        assertEquals(1, shelves.size());
        Collection shelf = shelves.get(0);
        assertEquals("Neon Noir", shelf.name());
        assertEquals("pink", shelf.accent());
        assertEquals("Rain and chrome.", shelf.blurb());
        assertEquals(List.of(firstSaved, secondSaved), shelf.memberIds());
    }

    @Test
    void oneSavedRowCanBelongToSeveralCollections() {
        long noir = collections.create(1L, "Neon Noir", "pink", "", TestData.NOW).get();
        long longHaul = collections.create(1L, "Long Haul", "lime", "", TestData.NOW).get();
        collections.addMember(noir, firstSaved, TestData.NOW).get();
        collections.addMember(longHaul, firstSaved, TestData.NOW).get();

        io.vavr.collection.List<Collection> shelves = collections.list(1L).get();

        assertEquals(2, shelves.size());
        assertTrue(shelves.forAll(shelf -> shelf.memberIds().contains(firstSaved)));
    }

    @Test
    void addingTheSameMemberTwiceIsANoOp() {
        long id = collections.create(1L, "Neon Noir", "pink", "", TestData.NOW).get();

        collections.addMember(id, firstSaved, TestData.NOW).get();
        collections.addMember(id, firstSaved, TestData.NOW).get();

        assertEquals(List.of(firstSaved), collections.list(1L).get().get(0).memberIds());
    }

    @Test
    void aTakenNameIsABadInputNotAStorageCrash() {
        collections.create(1L, "Neon Noir", "pink", "", TestData.NOW).get();

        var duplicate = collections.create(1L, "Neon Noir", "cyan", "", TestData.NOW);

        assertTrue(duplicate.isLeft(), duplicate.toString());
        assertInstanceOf(FetchError.BadInput.class, duplicate.getLeft());
        assertTrue(FetchError.uiMessage(duplicate.getLeft()).contains("already taken"));
    }

    @Test
    void renameToAnExistingNameIsRefused() {
        long first = collections.create(1L, "Neon Noir", "pink", "", TestData.NOW).get();
        collections.create(1L, "Long Haul", "lime", "", TestData.NOW).get();

        var rename = collections.update(1L, first, "Long Haul", "pink", "");

        assertTrue(rename.isLeft(), rename.toString());
        assertEquals("Neon Noir", collections.list(1L).get().get(0).name());
    }

    @Test
    void updateKeepsTheNameWhenOnlyTheAccentChanges() {
        long id = collections.create(1L, "Neon Noir", "pink", "old", TestData.NOW).get();

        assertTrue(collections.update(1L, id, "Neon Noir", "cyan", "new").get());

        Collection shelf = collections.list(1L).get().get(0);
        assertEquals("cyan", shelf.accent());
        assertEquals("new", shelf.blurb());
    }

    @Test
    void anEmptyOrOverlongNameIsRefused() {
        assertTrue(collections.create(1L, "  ", "pink", "", TestData.NOW).isLeft());
        assertTrue(collections.create(1L, "x".repeat(CollectionRepository.NAME_LIMIT + 1),
                "pink", "", TestData.NOW).isLeft());
        assertTrue(collections.create(1L, "Neon Noir", "orange", "", TestData.NOW).isLeft());
    }

    @Test
    void deletingACollectionLeavesTheSavedRowsAlone() {
        long id = collections.create(1L, "Neon Noir", "pink", "", TestData.NOW).get();
        collections.addMember(id, firstSaved, TestData.NOW).get();

        assertTrue(collections.delete(id).get());

        assertTrue(collections.list(1L).get().isEmpty());
        assertEquals(2, saved.queue(1L, TestData.all()).get().size());
    }

    @Test
    void deletingASavedRowDropsItFromEveryCollection() {
        long noir = collections.create(1L, "Neon Noir", "pink", "", TestData.NOW).get();
        long haul = collections.create(1L, "Long Haul", "lime", "", TestData.NOW).get();
        collections.addMember(noir, firstSaved, TestData.NOW).get();
        collections.addMember(haul, firstSaved, TestData.NOW).get();

        saved.remove(firstSaved).get();

        assertTrue(collections.list(1L).get().forAll(shelf -> shelf.memberIds().isEmpty()));
    }

    @Test
    void collectionsAreScopedToTheirUser() {
        database.write(context -> {
            context.execute("insert into \"user\" (id, name, created_at) values (2, 'guest', 1)");
            return null;
        });
        collections.create(1L, "Neon Noir", "pink", "", TestData.NOW).get();
        collections.create(2L, "Guest Shelf", "violet", "", TestData.NOW).get();

        assertEquals(List.of("Neon Noir"),
                collections.list(1L).get().map(Collection::name).toJavaList());
    }
}
