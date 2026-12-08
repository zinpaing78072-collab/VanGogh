package vangogh.account;

import com.password4j.Argon2Function;
import com.password4j.Password;
import com.password4j.types.Argon2;

/**
 * Argon2id password hashing at the OWASP-recommended parameters. The encoded
 * result carries its own salt, cost parameters and hash, so a stored hash
 * verifies with the parameters it was issued with: raising the cost keeps old
 * hashes valid, and {@link #needsRehash} tells a caller when to rewrite one.
 *
 * <p>Verification accepts only a bounded parameter window, so a damaged or
 * tampered row cannot force a huge allocation.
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

    /** Lowest memory cost a stored hash may ask for, in KiB. */
    static final int MIN_MEMORY_KIB = 8192;
    /** Highest memory cost a stored hash may ask for, in KiB. */
    static final int MAX_MEMORY_KIB = 65536;
    /** Lowest time cost a stored hash may ask for. */
    static final int MIN_ITERATIONS = 1;
    /** Highest time cost a stored hash may ask for. */
    static final int MAX_ITERATIONS = 8;
    /** Lowest parallelism a stored hash may ask for. */
    static final int MIN_PARALLELISM = 1;
    /** Highest parallelism a stored hash may ask for. */
    static final int MAX_PARALLELISM = 4;

    private static final String PREFIX = "$argon2id$";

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
        if (password == null || stored == null || !stored.startsWith(PREFIX)) {
            return false;
        }
        try {
            Argon2Function storedFunction = Argon2Function.getInstanceFromHash(stored);
            return withinAcceptedWindow(storedFunction)
                    && storedFunction.check(password, stored);
        } catch (RuntimeException e) {
            return false;
        }
    }

    /**
     * Whether a stored hash was issued with parameters other than the current
     * ones, or cannot be parsed, so a successful login should rewrite it.
     */
    public boolean needsRehash(String stored) {
        if (stored == null || !stored.startsWith(PREFIX)) {
            return true;
        }
        try {
            Argon2Function parsed = Argon2Function.getInstanceFromHash(stored);
            return parsed.getMemory() != MEMORY_KIB
                    || parsed.getIterations() != ITERATIONS
                    || parsed.getParallelism() != PARALLELISM
                    || parsed.getOutputLength() != OUTPUT_BYTES
                    || parsed.getVariant() != Argon2.ID;
        } catch (RuntimeException e) {
            return true;
        }
    }

    private static boolean withinAcceptedWindow(Argon2Function function) {
        return function.getMemory() >= MIN_MEMORY_KIB
                && function.getMemory() <= MAX_MEMORY_KIB
                && function.getIterations() >= MIN_ITERATIONS
                && function.getIterations() <= MAX_ITERATIONS
                && function.getParallelism() >= MIN_PARALLELISM
                && function.getParallelism() <= MAX_PARALLELISM
                && function.getOutputLength() == OUTPUT_BYTES
                && function.getVariant() == Argon2.ID;
    }
}
