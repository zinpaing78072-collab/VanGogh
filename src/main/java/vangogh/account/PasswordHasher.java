package vangogh.account;

import com.password4j.Argon2Function;
import com.password4j.Password;
import com.password4j.types.Argon2;

/**
 * Argon2id password hashing at the OWASP-recommended parameters. The encoded
 * result is self-describing (salt, parameters and hash in one string), so
 * verification needs nothing stored beside it.
 */
public final class PasswordHasher {

    /** Argon2 memory cost, in KiB (19 MiB). */
    static final int MEMORY_KIB = 19456;
    /** Argon2 time cost (iterations). */
    static final int ITERATIONS = 2;
    /** Argon2 parallelism. */
    static final int PARALLELISM = 1;
    /** Derived-key length, in bytes. */
    static final int OUTPUT_BYTES = 32;
    /** Random salt length, in bytes. */
    static final int SALT_BYTES = 16;

    private static final Argon2Function FUNCTION = Argon2Function.getInstance(
            MEMORY_KIB, ITERATIONS, PARALLELISM, OUTPUT_BYTES, Argon2.ID);

    /** Hashes the password with a fresh random salt and returns the encoded string. */
    public String hash(String password) {
        return Password.hash(password)
                .addRandomSalt(SALT_BYTES)
                .with(FUNCTION)
                .getResult();
    }

    /** Whether the password matches the stored encoded hash; never throws. */
    public boolean verify(String password, String stored) {
        if (password == null || stored == null) {
            return false;
        }
        try {
            return Password.check(password, stored).with(FUNCTION);
        } catch (RuntimeException e) {
            return false;
        }
    }
}
