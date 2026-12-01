package vangogh.library;

import org.junit.jupiter.api.Test;
import vangogh.storage.model.Poster;

import java.util.Base64;

import static org.junit.jupiter.api.Assertions.*;

/** The data-URI seam between the artwork stream and {@code item.poster}. */
class PosterCodecTest {

    private static final byte[] BYTES = {1, 2, 3, 4};

    @Test
    void roundTripsBytesAndMime() {
        Poster decoded = PosterCodec.decode(PosterCodec.dataUri(new Poster(BYTES, "image/jpeg")))
                .get();

        assertArrayEquals(BYTES, decoded.bytes());
        assertEquals("image/jpeg", decoded.mime());
    }

    @Test
    void decodesTheShapeThePageReceives() {
        String uri = "data:image/png;base64," + Base64.getEncoder().encodeToString(BYTES);

        Poster poster = PosterCodec.decode(uri).get();

        assertArrayEquals(BYTES, poster.bytes());
        assertEquals("image/png", poster.mime());
    }

    @Test
    void malformedOrNonImageUrisAreNone() {
        assertTrue(PosterCodec.decode(null).isEmpty());
        assertTrue(PosterCodec.decode("not-a-data-uri").isEmpty());
        assertTrue(PosterCodec.decode("data:text/plain;base64,AQID").isEmpty());
        assertTrue(PosterCodec.decode("data:image/jpeg;base64,not base64!").isEmpty());
        assertTrue(PosterCodec.decode("data:image/jpeg;base64,").isEmpty());
        assertTrue(PosterCodec.decode("data:image/jpeg,AQID").isEmpty());
    }

    @Test
    void aMissingMimeFallsBackToJpeg() {
        assertTrue(PosterCodec.dataUri(new Poster(BYTES, null))
                .startsWith("data:image/jpeg;base64,"));
    }
}
