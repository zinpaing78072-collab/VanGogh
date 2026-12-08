package vangogh.account;

import io.vavr.control.Either;
import org.junit.jupiter.api.Test;
import vangogh.error.FetchError;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The policy is length plus the breach list, nothing else: no composition
 * rules and no trimming.
 */
class PasswordPolicyTest {

    private final PasswordPolicy policy = new PasswordPolicy();

    @Test
    void rejectsPasswordsBelowTheFloor() {
        Either<FetchError, String> result = policy.check("abcdefg");

        FetchError.Auth auth = assertInstanceOf(FetchError.Auth.class, result.getLeft());
        assertEquals(FetchError.Auth.Reason.WEAK_PASSWORD, auth.reason());
        assertEquals("password.tooShort", auth.op());
    }

    @Test
    void acceptsEightCharacters() {
        Either<FetchError, String> result = policy.check("kq7mz2vx");

        assertTrue(result.isRight());
        assertEquals("kq7mz2vx", result.get());
    }

    @Test
    void rejectsPasswordsAboveTheCeiling() {
        Either<FetchError, String> result = policy.check("a".repeat(129));

        FetchError.Auth auth = assertInstanceOf(FetchError.Auth.class, result.getLeft());
        assertEquals("password.tooLong", auth.op());
        assertEquals(FetchError.Auth.Reason.WEAK_PASSWORD, auth.reason());
    }

    @Test
    void acceptsTheCeiling() {
        String password = "a".repeat(128);

        Either<FetchError, String> result = policy.check(password);

        assertTrue(result.isRight(), result.toString());
        assertEquals(password, result.get());
    }

    @Test
    void rejectsABreachedPassword() {
        Either<FetchError, String> result = policy.check("password");

        FetchError.Auth auth = assertInstanceOf(FetchError.Auth.class, result.getLeft());
        assertEquals("password.tooCommon", auth.op());
        assertEquals(FetchError.Auth.Reason.WEAK_PASSWORD, auth.reason());
    }

    @Test
    void imposesNoCompositionRules() {
        Either<FetchError, String> result = policy.check("P@ssw0rd");

        assertTrue(result.isRight());
        assertEquals("P@ssw0rd", result.get());
    }

    @Test
    void rejectsNull() {
        Either<FetchError, String> result = policy.check(null);

        assertTrue(result.isLeft());
    }
}
