package vangogh.account;

import org.junit.jupiter.api.Test;

import java.security.SecureRandom;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The emailed six-digit code: generation keeps leading zeros, storage is a
 * salted HMAC-SHA256 so the small code space is not directly readable, and
 * verification is a plain {@code false} for anything wrong or damaged.
 */
class OtpCodeTest {

    private static final Pattern SIX_ASCII_DIGITS = Pattern.compile("[0-9]{6}");
    private static final Pattern STORED = Pattern.compile("hmac-sha256\\$[0-9a-f]{32}\\$[0-9a-f]{64}");

    @Test
    void generatesSixAsciiDigits() {
        SecureRandom random = new SecureRandom();
        Set<String> distinct = new HashSet<>();

        for (int i = 0; i < 1000; i++) {
            String code = OtpCode.generate(random);
            assertTrue(SIX_ASCII_DIGITS.matcher(code).matches(), code);
            distinct.add(code);
        }

        assertTrue(distinct.size() > 900, "only " + distinct.size() + " distinct codes in 1000 draws");
    }

    @Test
    void drawsFromTheGivenRandom() {
        int[] bound = {-1};
        SecureRandom pinned = new SecureRandom() {
            @Override
            public int nextInt(int value) {
                bound[0] = value;
                return 42;
            }
        };

        assertEquals("000042", OtpCode.generate(pinned));
        assertEquals(1_000_000, bound[0]);
    }

    @Test
    void roundTripsTheCode() {
        String stored = OtpCode.hash("012345");

        assertTrue(STORED.matcher(stored).matches(), stored);
        assertTrue(OtpCode.verify("012345", stored));
    }

    @Test
    void rejectsAWrongCode() {
        String stored = OtpCode.hash("012345");

        assertFalse(OtpCode.verify("012346", stored));
        assertFalse(OtpCode.verify("12345", stored));
    }

    @Test
    void saltsEveryHashSeparately() {
        String first = OtpCode.hash("012345");
        String second = OtpCode.hash("012345");

        assertNotEquals(first, second);
        assertTrue(OtpCode.verify("012345", first));
        assertTrue(OtpCode.verify("012345", second));
    }

    @Test
    void rejectsATamperedSaltMacOrPrefix() {
        String stored = OtpCode.hash("012345");
        String[] parts = stored.split("\\$", -1);

        String tamperedSalt = parts[0] + "$" + flip(parts[1]) + "$" + parts[2];
        String tamperedMac = parts[0] + "$" + parts[1] + "$" + flip(parts[2]);
        String tamperedPrefix = "hmac-sha257$" + parts[1] + "$" + parts[2];

        assertFalse(OtpCode.verify("012345", tamperedSalt));
        assertFalse(OtpCode.verify("012345", tamperedMac));
        assertFalse(OtpCode.verify("012345", tamperedPrefix));
    }

    @Test
    void nullAndBlankAreFalse() {
        String stored = OtpCode.hash("012345");

        assertFalse(OtpCode.verify(null, stored));
        assertFalse(OtpCode.verify("", stored));
        assertFalse(OtpCode.verify("   ", stored));
        assertFalse(OtpCode.verify("012345", null));
        assertFalse(OtpCode.verify("012345", ""));
        assertFalse(OtpCode.verify("012345", "   "));
    }

    @Test
    void malformedStoredValuesAreFalseNotAnException() {
        String stored = OtpCode.hash("012345");

        assertFalse(OtpCode.verify("012345", "not-a-hash"));
        assertFalse(OtpCode.verify("012345", "hmac-sha256$"));
        assertFalse(OtpCode.verify("012345", "hmac-sha256$$"));
        assertFalse(OtpCode.verify("012345", "hmac-sha256$abc$def"));
        assertFalse(OtpCode.verify("012345", stored + "$"));
        assertFalse(OtpCode.verify("012345", stored + "x"));
        assertFalse(OtpCode.verify("012345", stored.replace("$", "_")));
        // Longer than any valid stored value; rejected before it is split.
        assertFalse(OtpCode.verify("012345", "$".repeat(10_000)));
    }

    @Test
    void rejectsNonHexInAnOtherwiseWellSizedValue() {
        String nonHexSalt = "hmac-sha256$" + "z".repeat(32) + "$" + "0".repeat(64);
        String nonHexMac = "hmac-sha256$" + "0".repeat(32) + "$" + "z".repeat(64);

        assertFalse(OtpCode.verify("012345", nonHexSalt));
        assertFalse(OtpCode.verify("012345", nonHexMac));
    }

    @Test
    void constantsMatchThePolicy() {
        assertEquals(600, OtpCode.TTL_SECONDS);
        assertEquals(5, OtpCode.MAX_ATTEMPTS);
        assertEquals(60, OtpCode.RESEND_COOLDOWN_SECONDS);
        assertEquals(5, OtpCode.SEND_CAP_PER_HOUR);
    }

    private static String flip(String hex) {
        char replacement = hex.charAt(0) == 'a' ? 'b' : 'a';
        return replacement + hex.substring(1);
    }
}
