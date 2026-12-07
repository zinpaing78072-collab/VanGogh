package vangogh.account;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The bundled breach list is read from the classpath once, and membership is
 * case-insensitive.
 */
class BreachListTest {

    private final BreachList breaches = BreachList.bundled();

    @Test
    void holdsTheMostCommonPasswords() {
        assertTrue(breaches.contains("password"));
        assertTrue(breaches.contains("12345678"));
    }

    @Test
    void comparesCaseInsensitively() {
        assertTrue(breaches.contains("PASSWORD"));
    }

    @Test
    void leavesRandomStringsAlone() {
        assertFalse(breaches.contains("q7Zr2Lm9Xw4Kp8Vt6Nb3Yc5Hd1Js0Fg"));
    }

    @Test
    void shipsTheFullList() {
        assertTrue(breaches.size() >= 9_000, "expected at least 9 000 entries");
    }
}
