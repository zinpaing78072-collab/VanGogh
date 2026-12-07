package vangogh.account;

import com.password4j.Argon2Function;
import com.password4j.Password;
import com.password4j.types.Argon2;
import org.junit.jupiter.api.Test;

import java.util.Base64;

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
        assertTrue(stored.startsWith("$argon2id$v=19$m=19456,t=2,p=1$"), stored);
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
    void aHashIssuedWithTunedParametersStillVerifies() {
        String stored = hashWith(65536, 3, 1, 32);

        assertTrue(hasher.verify(PASSWORD, stored));
        assertFalse(hasher.verify("wrong password", stored));
    }

    @Test
    void needsRehashOnlyWhenTheParametersChanged() {
        assertFalse(hasher.needsRehash(hasher.hash(PASSWORD)));
        assertTrue(hasher.needsRehash(hashWith(65536, 3, 1, 32)));
        assertTrue(hasher.needsRehash("not-a-hash"));
        assertTrue(hasher.needsRehash(null));
    }

    @Test
    void anOutOfBoundsMemoryCostIsFalseWithoutAnAllocation() {
        String salt = Base64.getEncoder().withoutPadding().encodeToString(new byte[16]);
        String hash = Base64.getEncoder().withoutPadding().encodeToString(new byte[32]);
        String stored = "$argon2id$v=19$m=1048576,t=2,p=1$" + salt + "$" + hash;

        assertFalse(hasher.verify(PASSWORD, stored));
        assertTrue(hasher.needsRehash(stored));
    }

    @Test
    void malformedStoredHashIsFalseNotAnException() {
        assertFalse(hasher.verify("x", "not-a-hash"));
        assertFalse(hasher.verify("x", "$argon2i$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA"));
        assertFalse(hasher.verify(null, hasher.hash(PASSWORD)));
        assertFalse(hasher.verify(PASSWORD, null));
    }

    private static String hashWith(int memory, int iterations, int parallelism, int bytes) {
        Argon2Function function = Argon2Function.getInstance(
                memory, iterations, parallelism, bytes, Argon2.ID);
        return Password.hash(PASSWORD).addRandomSalt(16).with(function).getResult();
    }
}
