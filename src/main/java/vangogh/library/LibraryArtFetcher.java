package vangogh.library;

import io.vavr.control.Option;

/**
 * The one seam the My Lists controller needs from the content sources: turn a
 * saved item's source artwork URL into a data URI. Tests inject a stub so no
 * real network is touched.
 */
@FunctionalInterface
public interface LibraryArtFetcher {

    Option<String> fetch(String form, String artUrl);
}
