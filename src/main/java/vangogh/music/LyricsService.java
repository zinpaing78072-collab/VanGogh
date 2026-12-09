package vangogh.music;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import io.vavr.control.Either;
import io.vavr.control.Try;
import vangogh.error.FetchError;
import vangogh.net.LrclibClient;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Lyrics lookup for the song-detail page, backed by LRCLIB.
 *
 * <p>Genius' API offers no lyric text (only the {@code lyrics_state} flag and a
 * link), so the detail controller asks this service for the song after the
 * detail itself has already been handed to the page. The search runs on the IO
 * pool and never gates the detail reply.
 *
 * <p>Matching is deliberate: LRCLIB's search is keyword based and returns up to
 * 20 records, so the winner is the record whose title and artist normalise to
 * the requested ones. A result that only shares a word with the title is
 * rejected rather than shown as the wrong song's lyrics — a miss is honest,
 * mismatched lyrics are not. When the title+artist query misses, one title-only
 * retry catches records whose artist spelling differs.
 */
public class LyricsService {

    /** One LRC timestamp tag: {@code [mm:ss]}, {@code [mm:ss.xx]} or {@code [mm:ss:xx]}. */
    private static final Pattern LRC_TAG =
            Pattern.compile("^\\[(\\d{1,3}):(\\d{2})(?:[.:](\\d{2,3}))?]\\s?(.*)$");

    /**
     * A record must at least contain the title (40 points) to be accepted; a
     * weak overlap is not enough to risk painting the wrong lyrics.
     */
    private static final int MIN_SCORE = 40;

    private final LrclibClient client;

    public LyricsService() {
        this(new LrclibClient());
    }

    /** Package-private seam: tests inject a stubbed client. */
    LyricsService(LrclibClient client) {
        this.client = client;
    }

    /** Test seam: a lookup that never touches the network. */
    public static LyricsService disabled() {
        return new LyricsService(null);
    }

    /**
     * Finds the best lyrics record for {@code title} by {@code artist}.
     *
     * <p>A transport/HTTP failure is a left (the panel can say the lookup
     * failed); "no record" is a right carrying {@link SongLyrics#NOT_FOUND}.
     */
    public Either<FetchError, SongLyrics> search(String title, String artist) {
        if (client == null) {
            return Either.right(SongLyrics.notFound());
        }
        String wantedTitle = clean(title);
        String wantedArtist = clean(artist);
        if (wantedTitle.isEmpty()) {
            return Either.right(SongLyrics.notFound());
        }

        Either<FetchError, SongLyrics> attempt =
                lookup(wantedTitle + " " + wantedArtist, wantedTitle, wantedArtist);
        if (attempt.isLeft()
                || SongLyrics.FOUND.equals(attempt.get().status())
                || SongLyrics.INSTRUMENTAL.equals(attempt.get().status())) {
            return attempt;
        }
        if (wantedArtist.isEmpty()) {
            return attempt;
        }

        Either<FetchError, SongLyrics> titleOnly =
                lookup(wantedTitle, wantedTitle, wantedArtist);
        return titleOnly.isLeft() ? attempt : titleOnly;
    }

    private Either<FetchError, SongLyrics> lookup(String query, String title, String artist) {
        return client.search(query)
                .toEither()
                .mapLeft(error -> (FetchError) new FetchError.Transport("LRCLIB search", error))
                .flatMap(response -> response.isSuccess()
                        ? parse(response.body, title, artist)
                        : Either.left(new FetchError.HttpStatus(
                                "LRCLIB search", response.statusCode, excerpt(response.body))));
    }

    private Either<FetchError, SongLyrics> parse(String body, String title, String artist) {
        return Try.of(() -> {
            JsonElement root = JsonParser.parseString(body == null ? "[]" : body);
            if (!root.isJsonArray()) {
                return SongLyrics.notFound();
            }

            JsonObject best = null;
            int bestScore = 0;
            int instrumentals = 0;
            for (JsonElement element : root.getAsJsonArray()) {
                if (!element.isJsonObject()) {
                    continue;
                }
                JsonObject record = element.getAsJsonObject();
                if (flag(record, "instrumental")) {
                    instrumentals += 1;
                    continue;
                }
                String synced = text(record, "syncedLyrics");
                String plain = text(record, "plainLyrics");
                if (synced.isEmpty() && plain.isEmpty()) {
                    continue;
                }
                int score = score(title, artist, record) + (synced.isEmpty() ? 0 : 5);
                if (score > bestScore) {
                    bestScore = score;
                    best = record;
                }
            }

            if (best == null) {
                return instrumentals > 0 ? SongLyrics.instrumental() : SongLyrics.notFound();
            }
            if (bestScore < MIN_SCORE) {
                return SongLyrics.notFound();
            }

            String synced = text(best, "syncedLyrics");
            if (!synced.isEmpty()) {
                java.util.List<LyricsLine> timedLines = parseLrc(synced);
                if (!timedLines.isEmpty()) {
                    return SongLyrics.found(timedLines, true);
                }
            }
            java.util.List<LyricsLine> plainLines = plainLines(text(best, "plainLyrics"));
            return plainLines.isEmpty() ? SongLyrics.notFound() : SongLyrics.found(plainLines, false);
        }).toEither()
                .mapLeft(error -> (FetchError) new FetchError.Payload(
                        "LRCLIB", "search payload shape", error));
    }

    /** Title/artist proximity; an exact title alone already clears the bar. */
    private static int score(String title, String artist, JsonObject record) {
        String wantedTitle = normalize(title);
        String wantedArtist = normalize(artist);
        String recordTitle = normalize(text(record, "trackName"));
        String recordArtist = normalize(text(record, "artistName"));

        int score = 0;
        if (!wantedTitle.isEmpty() && wantedTitle.equals(recordTitle)) {
            score += 100;
        } else if (!wantedTitle.isEmpty() && recordTitle.contains(wantedTitle)) {
            score += 40;
        } else if (!recordTitle.isEmpty() && wantedTitle.contains(recordTitle)) {
            score += 25;
        }

        if (!wantedArtist.isEmpty() && wantedArtist.equals(recordArtist)) {
            score += 60;
        } else if (!wantedArtist.isEmpty() && recordArtist.contains(wantedArtist)) {
            score += 20;
        } else if (!recordArtist.isEmpty() && wantedArtist.contains(recordArtist)) {
            score += 10;
        }
        return score;
    }

    /** LRC lines to the page's {@code m:ss} gutter format. */
    static java.util.List<LyricsLine> parseLrc(String synced) {
        java.util.List<LyricsLine> lines = new ArrayList<>();
        for (String raw : synced.split("\\R")) {
            Matcher matcher = LRC_TAG.matcher(raw.trim());
            if (!matcher.matches()) {
                continue;
            }
            int minutes = Integer.parseInt(matcher.group(1));
            int seconds = Integer.parseInt(matcher.group(2));
            lines.add(new LyricsLine(
                    String.format(Locale.ROOT, "%d:%02d", minutes, seconds),
                    matcher.group(4).trim()));
        }
        return lines;
    }

    /** Plain lyrics keep their verse breaks; no timestamp means no seeking. */
    static java.util.List<LyricsLine> plainLines(String plain) {
        if (plain == null || plain.isBlank()) {
            return java.util.List.of();
        }
        java.util.List<LyricsLine> lines = new ArrayList<>();
        for (String raw : plain.strip().split("\\R")) {
            lines.add(new LyricsLine("", raw.strip()));
        }
        return lines;
    }

    private static String clean(String value) {
        return value == null ? "" : value.trim();
    }

    private static String normalize(String value) {
        if (value == null || value.isEmpty()) {
            return "";
        }
        String folded = Normalizer.normalize(value.toLowerCase(Locale.ROOT), Normalizer.Form.NFD);
        return folded.replaceAll("\\p{M}+", "").replaceAll("[^\\p{L}\\p{N}]+", "");
    }

    private static String text(JsonObject object, String field) {
        JsonElement value = object.get(field);
        if (value == null || value.isJsonNull() || !value.isJsonPrimitive()) {
            return "";
        }
        return value.getAsString().trim();
    }

    private static boolean flag(JsonObject object, String field) {
        JsonElement value = object.get(field);
        return value != null
                && value.isJsonPrimitive()
                && value.getAsJsonPrimitive().isBoolean()
                && value.getAsBoolean();
    }

    private static String excerpt(String body) {
        if (body == null || body.isBlank()) {
            return "";
        }
        String text = body.strip();
        return text.length() <= 160 ? text : text.substring(0, 160);
    }
}
