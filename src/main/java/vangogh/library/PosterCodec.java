package vangogh.library;

import io.vavr.control.Option;
import vangogh.storage.model.Poster;

import java.util.Base64;

/**
 * The data-URI shape the artwork stream already speaks, and its reverse when a
 * fetched poster is cached in {@code item.poster}. Keeping the page contract as
 * a data URI means the storage change stays on the Java side.
 */
public final class PosterCodec {

    private static final String DATA_PREFIX = "data:";
    private static final String BASE64_MARKER = ";base64,";
    private static final String DEFAULT_MIME = "image/jpeg";

    private PosterCodec() {
    }

    /** Decodes {@code data:image/…;base64,…}; malformed input is {@code None}. */
    public static Option<Poster> decode(String dataUri) {
        if (dataUri == null || !dataUri.startsWith(DATA_PREFIX)) {
            return Option.none();
        }
        int marker = dataUri.indexOf(BASE64_MARKER, DATA_PREFIX.length());
        if (marker < 0) {
            return Option.none();
        }
        String mime = dataUri.substring(DATA_PREFIX.length(), marker);
        if (!mime.startsWith("image/")) {
            return Option.none();
        }
        try {
            byte[] bytes = Base64.getDecoder()
                    .decode(dataUri.substring(marker + BASE64_MARKER.length()));
            return bytes.length == 0 ? Option.none() : Option.some(new Poster(bytes, mime));
        } catch (IllegalArgumentException malformed) {
            return Option.none();
        }
    }

    /** Rebuilds the data URI the page receives from cached bytes and MIME. */
    public static String dataUri(Poster poster) {
        String mime = poster.mime() == null || poster.mime().isBlank()
                ? DEFAULT_MIME
                : poster.mime();
        return DATA_PREFIX + mime + BASE64_MARKER
                + Base64.getEncoder().encodeToString(poster.bytes());
    }
}
