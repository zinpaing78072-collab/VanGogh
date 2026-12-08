package vangogh.controller;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/**
 * The Appearance card's backend. The reply must always carry a known theme and
 * the full chip list, and a bad id must be refused without touching the file.
 */
class ThemeControllerTest {

    @TempDir
    Path temp;

    private Path file() {
        return temp.resolve("theme.conf");
    }

    @Test
    void loadWithoutAFilePaintsTheDefaultAndTheThemeList() {
        var reply = new ThemeController(file()).loadTheme();

        assertEquals("ok", reply.status());
        assertNull(reply.error());
        assertEquals("starry", reply.theme());
        assertEquals(List.of("starry", "liquidneon", "darkplatinum",
                        "starryalt", "liquidneonalt", "darkplatinumalt"),
                reply.themes().stream().map(t -> t.id()).toList());
        assertEquals("Starry Night", reply.themes().get(0).label());
        assertEquals("Liquid Neon", reply.themes().get(1).label());
        assertEquals("Dark Platinum", reply.themes().get(2).label());
        assertEquals("Starry Night Alt", reply.themes().get(3).label());
        assertEquals("Liquid Neon Alt", reply.themes().get(4).label());
        assertEquals("Dark Platinum Alt", reply.themes().get(5).label());
    }

    @Test
    void saveWritesTheThemeAndEchoesIt() throws Exception {
        var reply = new ThemeController(file()).saveTheme("liquidneon");

        assertEquals("ok", reply.status());
        assertEquals("liquidneon", reply.theme());
        assertTrue(Files.readString(file()).contains("theme = liquidneon"));
    }

    @Test
    void saveRejectsAnUnknownThemeAndLeavesTheFileAlone() {
        var controller = new ThemeController(file());

        var reply = controller.saveTheme("vaporwave");

        assertEquals("error", reply.status());
        assertNotNull(reply.error());
        assertTrue(reply.error().contains("vaporwave"));
        assertEquals("starry", reply.theme(), "the reply still reports the stored theme");
        assertFalse(Files.exists(file()));
    }

    @Test
    void aSavedThemeIsWhatTheNextLoadPaints() {
        var controller = new ThemeController(file());
        controller.saveTheme("liquidneon");

        assertEquals("liquidneon", controller.loadTheme().theme());
    }

    @Test
    void everyThemeStartsWithTheUntouchedBackdrop() {
        var reply = new ThemeController(file()).loadTheme();

        assertEquals(6, reply.backdrops().size());
        for (var entry : reply.backdrops()) {
            assertEquals(1.0, entry.brightness(), 0.0001, entry.theme());
            assertEquals(0.0, entry.blur(), 0.0001, entry.theme());
        }
    }

    @Test
    void backdropTuningIsStoredPerTheme() {
        var controller = new ThemeController(file());

        assertEquals("ok", controller.saveBackdrop("liquidneon", 0.6, 4).status());
        assertEquals("ok", controller.saveBackdrop("starry", 1.3, 9).status());
        var reply = controller.loadTheme();

        assertEquals(0.6, entryFor(reply, "liquidneon").brightness(), 0.0001);
        assertEquals(4.0, entryFor(reply, "liquidneon").blur(), 0.0001);
        assertEquals(1.3, entryFor(reply, "starry").brightness(), 0.0001);
        assertEquals(9.0, entryFor(reply, "starry").blur(), 0.0001);
        assertEquals(0.0, entryFor(reply, "darkplatinum").blur(), 0.0001,
                "an untuned skin keeps the default");
    }

    @Test
    void backdropValuesAreClampedAtTheBoundary() {
        var reply = new ThemeController(file()).saveBackdrop("starry", 9, -2);

        assertEquals(1.5, entryFor(reply, "starry").brightness(), 0.0001);
        assertEquals(0.0, entryFor(reply, "starry").blur(), 0.0001);
    }

    @Test
    void anUnknownThemeCannotOwnABackdrop() {
        var reply = new ThemeController(file()).saveBackdrop("vaporwave", 0.6, 4);

        assertEquals("error", reply.status());
        assertNotNull(reply.error());
        assertTrue(reply.error().contains("vaporwave"));
    }

    private static vangogh.theme.BackdropConfig.Entry entryFor(
            ThemeController.ThemeReply reply, String theme) {
        return reply.backdrops().stream()
                .filter(entry -> entry.theme().equals(theme))
                .findFirst()
                .orElseThrow();
    }
}
