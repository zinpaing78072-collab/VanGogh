package vangogh.net;

/**
 * The demo API keys, in one place. Each can be overridden by its environment
 * variable; the baked-in values are the course demo fallbacks the app has
 * always shipped with.
 *
 * <p>Kept separate from the controllers because the My Lists artwork fetcher
 * needs the same TMDB / IGDB credentials as the browse slices.
 */
public final class ApiKeys {

    // Twitch application credentials for IGDB. The same demo-key treatment as
    // TMDB/TheGamesDB: env vars win, the baked-in values are the fallback.
    private static final String IGDB_CLIENT_ID_ENV = "IGDB_CLIENT_ID";
    private static final String IGDB_CLIENT_SECRET_ENV = "IGDB_CLIENT_SECRET";
    private static final String IGDB_CLIENT_ID = "ipx9xqift1u469c2jwwju3qlpob01a";
    private static final String IGDB_CLIENT_SECRET = "sqpdryije0scdqrxsli5dq7ujin4yc";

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
                ? "d01f1342bb53e07d0b179622bdf26e2d68cac241069191f6c362a77c8de03615"
                : key;
    }

    /** IGDB's Twitch client id; env var wins, this demo value is the fallback. */
    public static String igdbClientId() {
        String value = System.getenv(IGDB_CLIENT_ID_ENV);
        return value == null || value.isEmpty() ? IGDB_CLIENT_ID : value;
    }

    /** IGDB's Twitch client secret; env var wins, this demo value is the fallback. */
    public static String igdbClientSecret() {
        String value = System.getenv(IGDB_CLIENT_SECRET_ENV);
        return value == null || value.isEmpty() ? IGDB_CLIENT_SECRET : value;
    }
}
