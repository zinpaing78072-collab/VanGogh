package vangogh.account;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.Locale;

/**
 * The emailed six-digit confirmation code and the policy constants around it.
 * A code is drawn from a caller-supplied {@link SecureRandom}, and storage is
 * salted HMAC-SHA256: a six-digit space is only a million values, so an
 * unsalted fast digest of it could be brute-forced straight out of the
 * database.
 *
 * <p>Verification parses only a bounded stored format and never throws; any
 * null, blank or damaged value is {@code false}.
 */
public final class OtpCode {

    /** How long an issued code stays valid, in seconds. */
    public static final int TTL_SECONDS = 600;
    /** Wrong guesses a code survives before it is dead. */
    public static final int MAX_ATTEMPTS = 5;
    /** Wait before another code may be sent, in seconds. */
    public static final int RESEND_COOLDOWN_SECONDS = 60;
    /** Sends allowed per user per hour; the anti-relay cap, not UX. */
    public static final int SEND_CAP_PER_HOUR = 5;

    /** Values a six-digit code can take. */
    private static final int CODE_BOUND = 1_000_000;
    /** Random salt length, in bytes; a fresh one per {@link #hash} call. */
    private static final int SALT_BYTES = 16;
    /** HMAC-SHA256 output length, in bytes. */
    private static final int MAC_BYTES = 32;

    private static final String PREFIX = "hmac-sha256";
    private static final String ALGORITHM = "HmacSHA256";
    /** Exact length of the stored form: prefix, two separators and both hex fields. */
    private static final int STORED_LENGTH = PREFIX.length() + 1 + SALT_BYTES * 2 + 1 + MAC_BYTES * 2;

    private static final SecureRandom SALTS = new SecureRandom();
    private static final HexFormat HEX = HexFormat.of();

    private OtpCode() {
    }

    /** A fresh six-digit code, keeping leading zeros. */
    public static String generate(SecureRandom random) {
        return String.format(Locale.ROOT, "%06d", random.nextInt(CODE_BOUND));
    }

    /** The stored form: {@code hmac-sha256$<salt hex>$<mac hex>} with a new salt. */
    public static String hash(String code) {
        byte[] salt = new byte[SALT_BYTES];
        SALTS.nextBytes(salt);
        return PREFIX + "$" + HEX.formatHex(salt) + "$" + HEX.formatHex(mac(code, salt));
    }

    /** Whether the code matches the stored hash; never throws. */
    public static boolean verify(String code, String stored) {
        if (isBlank(code) || isBlank(stored) || stored.length() != STORED_LENGTH) {
            return false;
        }
        String[] parts = stored.split("\\$", -1);
        if (parts.length != 3
                || !PREFIX.equals(parts[0])
                || parts[1].length() != SALT_BYTES * 2
                || parts[2].length() != MAC_BYTES * 2) {
            return false;
        }
        try {
            byte[] salt = HEX.parseHex(parts[1]);
            byte[] expected = HEX.parseHex(parts[2]);
            return MessageDigest.isEqual(expected, mac(code, salt));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private static byte[] mac(String code, byte[] salt) {
        try {
            Mac mac = Mac.getInstance(ALGORITHM);
            mac.init(new SecretKeySpec(salt, ALGORITHM));
            return mac.doFinal(code.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(ALGORITHM + " is unavailable", e);
        }
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}
