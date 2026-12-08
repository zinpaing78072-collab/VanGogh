package vangogh.storage.model;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class CredentialsTest {

    private static final String HASH = "$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA";

    @Test
    void toStringRedactsTheHash() {
        String rendered = new Credentials(1L, "person@example.com", HASH).toString();

        assertFalse(rendered.contains("$argon2id"), rendered);
        assertFalse(rendered.contains("c2FsdA"), rendered);
        assertTrue(rendered.contains("person@example.com"), rendered);
    }

    @Test
    void theHashIsStillAvailableToCallers() {
        assertEquals(HASH, new Credentials(1L, "person@example.com", HASH).passwordHash());
    }
}
