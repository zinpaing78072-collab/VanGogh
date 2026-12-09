package vangogh.music;

/**
 * Placeholder payloads for the two song-detail fields no current source can
 * fill: track duration (not in the Genius API) and audio (no stream). The page
 * labels them as demo data. Lyrics are real now — {@link LyricsService} fetches
 * them from LRCLIB and they stream through their own drain.
 */
final class DummyMedia {

    /** 4:12 — the length the design uses; visibly a placeholder, not a guess. */
    static final int DURATION_SECONDS = 252;

    /** No audio source is wired, so playback is a UI-only timer. */
    static final String AUDIO_URL = "";

    private DummyMedia() {
    }

    /** Stable per-related-song placeholder length, 2:30–4:29. */
    static int relatedDurationSeconds(String id) {
        return 150 + Math.floorMod(String.valueOf(id).hashCode(), 120);
    }
}
