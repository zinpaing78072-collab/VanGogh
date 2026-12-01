package vangogh.net;

import io.vavr.control.Try;

/**
 * The trending chart rows for the music form: song title + artist only, no
 * Genius id yet. A seam so the service can be tested without a live third-party
 * call, and so the chart provider can change in one place.
 */
public interface ChartSource {

    Try<ApiResponse> chartTracks();
}
