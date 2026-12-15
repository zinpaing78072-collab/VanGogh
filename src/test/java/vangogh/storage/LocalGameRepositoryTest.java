package vangogh.storage;

import io.vavr.collection.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.storage.model.LocalGame;
import vangogh.storage.model.LocalGameDraft;

import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;

class LocalGameRepositoryTest {

    @TempDir
    Path temp;

    private Database database;
    private LocalGameRepository games;
    private long userId;

    @BeforeEach
    void setUp() {
        database = Database.open(temp.resolve("games.db"));
        games = new LocalGameRepository(database);
        userId = new UserRepository(database).local().get().id();
    }

    @AfterEach
    void tearDown() {
        database.close();
    }

    @Test
    void addingTheSameKeyTwiceKeepsOneRow() {
        LocalGameDraft draft = new LocalGameDraft(
                "thegamesdb:42", "Hades", 2020, "Roguelike", "https://example.test/hades.jpg");

        assertEquals(1, games.add(userId, draft, null, null, 100).get());
        assertEquals(0, games.add(userId, draft, null, null, 200).get());

        List<LocalGame> rows = games.list(userId).get();
        assertEquals(1, rows.size());
        assertEquals("Hades", rows.get(0).title());
        assertEquals(100, rows.get(0).addedAt(), "the first add owns the timestamp");
        assertNull(rows.get(0).folder());
    }

    @Test
    void linkingWritesTheInstallAndPlayedTimestamp() {
        LocalGameDraft draft = new LocalGameDraft("thegamesdb:7", "Celeste", 2018, "", "");
        games.add(userId, draft, null, null, 100).get();

        assertEquals(1, games.link(userId, "thegamesdb:7", "/games/celeste", "/games/celeste/celeste").get());
        assertEquals(1, games.touchPlayed(userId, "thegamesdb:7", 300).get());

        LocalGame row = games.find(userId, "thegamesdb:7").get().get();
        assertEquals("/games/celeste", row.folder());
        assertEquals("/games/celeste/celeste", row.executable());
        assertEquals(300, row.lastPlayedAt());
        assertEquals(0, row.playtimeSeconds(), "a row starts with no recorded playtime");
    }

    @Test
    void playtimeAccumulatesAcrossLaunches() {
        games.add(userId, new LocalGameDraft("thegamesdb:7", "Celeste", 2018, "", ""),
                null, null, 100).get();

        assertEquals(1, games.addPlaytime(userId, "thegamesdb:7", 90).get());
        assertEquals(1, games.addPlaytime(userId, "thegamesdb:7", 30).get());

        LocalGame row = games.find(userId, "thegamesdb:7").get().get();
        assertEquals(120, row.playtimeSeconds(), "increments add to the row's total");
        assertEquals(0, games.addPlaytime(userId, "thegamesdb:7", 0).get(),
                "a zero-length flush writes nothing");
    }

    @Test
    void removingDropsTheRowAndLeavesTheRest() {
        games.add(userId, new LocalGameDraft("thegamesdb:1", "One", 0, "", ""), null, null, 100).get();
        games.add(userId, new LocalGameDraft("thegamesdb:2", "Two", 0, "", ""), null, null, 200).get();

        assertEquals(1, games.remove(userId, "thegamesdb:1").get());
        assertEquals(List.of("thegamesdb:2"), games.list(userId).get().map(LocalGame::key));
    }

    @Test
    void launchFilesAreIdempotentAndLeaveWithTheirRow() {
        games.add(userId, new LocalGameDraft("thegamesdb:7", "Celeste", 2018, "", ""),
                "/games/celeste", "/games/celeste/celeste", 100).get();

        assertEquals(1, games.addLaunch(userId, "thegamesdb:7",
                "/games/celeste/launcher.exe", 200).get());
        assertEquals(0, games.addLaunch(userId, "thegamesdb:7",
                "/games/celeste/launcher.exe", 300).get(), "one path is one row");
        assertEquals(1, games.setExecutable(userId, "thegamesdb:7",
                "/games/celeste/launcher.exe").get());

        assertEquals(List.of("/games/celeste/launcher.exe"),
                games.launches(userId, "thegamesdb:7").get());
        assertEquals("/games/celeste/launcher.exe",
                games.find(userId, "thegamesdb:7").get().get().executable());

        assertEquals(1, games.remove(userId, "thegamesdb:7").get());
        assertTrue(games.launches(userId, "thegamesdb:7").get().isEmpty(),
                "the foreign key drops the launch files with the row");
    }

    @Test
    void aFolderCanOnlyBeClaimedOnce() {
        games.add(userId, new LocalGameDraft("thegamesdb:1", "One", 0, "", ""),
                "/games/shared", "/games/shared/one", 100).get();

        assertTrue(games.add(userId, new LocalGameDraft("thegamesdb:2", "Two", 0, "", ""),
                "/games/shared", "/games/shared/two", 200).isLeft(),
                "the partial unique index rejects a second owner");
    }
}
