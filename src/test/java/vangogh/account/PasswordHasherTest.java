package vangogh.account;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Argon2id hashing: the encoded string carries its own salt and parameters,
 * verification accepts only the right password, and a malformed stored value
 * is a plain {@code false}.
 */
class PasswordHasherTest {

    private static final String PASSWORD = "correct horse battery staple";

    private final PasswordHasher hasher = new PasswordHasher();

    @Test
    void roundTripsThePassword() {
        String stored = hasher.hash(PASSWORD);

        assertTrue(hasher.verify(PASSWORD, stored));
        assertFalse(hasher.verify("wrong password", stored));
        assertTrue(stored.startsWith("$argon2"));
        assertTrue(stored.contains("m=19456"));
    }

    @Test
    void saltsEveryHashSeparately() {
        String first = hasher.hash(PASSWORD);
        String second = hasher.hash(PASSWORD);

        assertNotEquals(first, second);
        assertTrue(hasher.verify(PASSWORD, first));
        assertTrue(hasher.verify(PASSWORD, second));
    }

    @Test
    void malformedStoredHashIsFalseNotAnException() {
        assertFalse(hasher.verify("x", "not-a-hash"));
    }
}
