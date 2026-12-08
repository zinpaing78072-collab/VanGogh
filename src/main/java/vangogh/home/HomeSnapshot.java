package vangogh.home;

import java.util.Map;

/**
 * What a launch paints: the cached set plus any artwork already stored for it,
 * keyed {@code form:sourceId}.
 *
 * <p>Artwork travels with the set so the first paint is complete — a rail that
 * has cached images never flashes a placeholder. Cards without an entry stream
 * in through {@code homeArt} as usual, and the page merges both into one art
 * map.
 */
public record HomeSnapshot(HomeSet set, Map<String, String> art) {

    public HomeSnapshot {
        art = art == null ? Map.of() : Map.copyOf(art);
    }
}
