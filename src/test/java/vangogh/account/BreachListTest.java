package vangogh.account;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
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
        assertEquals(9_913, breaches.size(),
                "10,000 lines, 9,913 distinct after lowercasing");
    }

    @Test
    void missingResourceThrowsIllegalStateWithItsName() {
        IllegalStateException error = assertThrows(IllegalStateException.class,
                () -> new BreachList("/account/absent-test-list.txt"));

        assertTrue(error.getMessage().contains("/account/absent-test-list.txt"),
                "message should name the resource, was: " + error.getMessage());
    }
}
