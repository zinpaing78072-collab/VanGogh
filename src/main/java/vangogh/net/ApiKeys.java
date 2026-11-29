package vangogh.net;

/**
 * The demo API keys, in one place. Each can be overridden by its environment
 * variable; the baked-in values are the course demo fallbacks the app has
 * always shipped with.
 *
 * <p>Kept separate from the controllers because the My Lists artwork fetcher
 * needs the same TMDB / TheGamesDB keys as the browse slices.
 */
public final class ApiKeys {

    private ApiKeys() {
    }

    public static String tmdb() {
        String key = System.getenv("TMDB_API_KEY");
        return key == null || key.isEmpty()
                ? "d0269af3b7b5a40e157c5e8ae28ff0a3"
                : key;
    }

    public static String tgdb() {
        String key = System.getenv("TGDB_API_KEY");
        return key == null || key.isEmpty()
                ? "bfd1d68433f6086d6cf88eab01be2aa610b50fc932d8cd19fd4965e3e29d5af9"
                : key;
    }
}
