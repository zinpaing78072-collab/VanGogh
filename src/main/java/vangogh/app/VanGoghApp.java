package vangogh.app;

import vangogh.cache.TrendingCache;
import vangogh.controller.AccountController;
import vangogh.controller.BookController;
import vangogh.controller.CreateController;
import vangogh.controller.GameController;
import vangogh.controller.GeniusController;
import vangogh.controller.HomeController;
import vangogh.controller.LibraryController;
import vangogh.controller.LocalBookController;
import vangogh.controller.LocalGameController;
import vangogh.controller.LocalMovieController;
import vangogh.controller.LocalMusicController;
import vangogh.controller.MovieController;
import vangogh.controller.MusicController;
import vangogh.controller.SavedSearchController;
import vangogh.controller.SettingsController;
import vangogh.controller.ThemeController;
import vangogh.library.LibraryService;
import vangogh.localbooks.LocalBookService;
import vangogh.localgames.LocalGameService;
import vangogh.localmovies.LocalMoviePosters;
import vangogh.localmovies.LocalMovieService;
import vangogh.localmusic.LocalMusicService;
import vangogh.movie.TmdbMovieService;
import vangogh.net.ApiKeys;
import build.krema.core.Krema;

/**
 * Single entry point for the Van Gogh Krema app. Deliberately does NOT extend
 * any
 * JavaFX class: classpath-based launches (VS Code's Run/Debug task,
 * exec-maven-plugin, or a bare {@code java -classpath}) work without
 * --module-path/--add-modules flags.
 *
 * <p>
 * macOS launch rule: {@code main()} runs on the process's first thread, so the
 * forked JVM must start with {@code -XstartOnFirstThread} as its first argument
 * (see the exec-maven-plugin config in pom.xml). Without it the process runs
 * cleanly but no window ever appears.
 */
public class VanGoghApp {

        private static final String ASSET_PREFIX = "/movie-page";

        public static void main(String[] args) {
                // krema-core 0.3.2 Windows gap: NativeLibraryLoader extracts only
                // webview.dll into a fresh temp dir, and Windows LoadLibrary does not
                // resolve webview.dll's libwinpthread-1.dll import from there (no
                // published krema release pre-loads companions yet). Pre-load the
                // companion ourselves BEFORE anything can load webview.dll — macOS/
                // Linux unaffected. See AppNativePreload. Remove once on krema 0.3.3+.
                AppNativePreload.run();

                // Constructed BEFORE the builder chain: new MovieController() inside
                // .commands(...) runs while the .events(...) consumer is still unread
                // (KremaBuilder only stores it; KremaApplication.run() invokes it),
                // so an eagerly-captured EventEmitter can only be null and posters
                // would never emit. Instead the controller receives the emitter via
                // setEventEmitter, which Krema calls inside run() — before the webview
                // navigates to the page, and therefore before any JS can request movies.
                TrendingCache trendingCache = TrendingCache.defaults();
                MovieController controller = new MovieController(trendingCache);
                GameController gameController = new GameController(trendingCache);
                MusicController musicController = new MusicController();
                GeniusController geniusController = new GeniusController(trendingCache);
                BookController bookController = new BookController(trendingCache);
                SettingsController settingsController = new SettingsController();
                ThemeController themeController = new ThemeController();
                LibraryService libraryService = new LibraryService();
                LibraryController libraryController = new LibraryController(libraryService);
                // Shares the one open connection: the account flow reads and writes the
                // same rows (session, user) and must not open a second database.
                AccountController accountController = new AccountController(libraryService.database());
                HomeController homeController = new HomeController();
                SavedSearchController savedSearchController = new SavedSearchController();
                LocalMusicService localMusicService = new LocalMusicService(libraryService.database());
                LocalMusicController localMusicController = new LocalMusicController(localMusicService);
                LocalGameService localGameService = new LocalGameService(libraryService.database());
                LocalGameController localGameController = new LocalGameController(localGameService);
                CreateController createController = new CreateController(libraryService.database());
                LocalBookService localBookService = new LocalBookService(libraryService.database());
                LocalBookController localBookController = new LocalBookController(localBookService);
                LocalMovieService localMovieService = new LocalMovieService(libraryService.database());
                LocalMoviePosters localMoviePosters = new LocalMoviePosters(
                                libraryService.database(), new TmdbMovieService(ApiKeys.tmdb()));
                LocalMovieController localMovieController = new LocalMovieController(
                                localMovieService, localMoviePosters);
                Krema.app()
                                .title("Van Gogh")
                                .identifier("van-gogh.krema")
                                .size(1200, 800)
                                .debug() // right-click → Inspect in the system webview to watch events
                                .prodAssets(ASSET_PREFIX) // serves src/main/resources/movie-page/index.html
                                .events(events -> {
                                        controller.setEventEmitter(events);
                                        gameController.setEventEmitter(events);
                                        musicController.setEventEmitter(events);
                                        geniusController.setEventEmitter(events);
                                        bookController.setEventEmitter(events);
                                        libraryController.setEventEmitter(events);
                                        homeController.setEventEmitter(events);
                                        localMovieController.setEventEmitter(events);
                                })
                                .commands(controller, gameController, musicController, geniusController, bookController,
                                                settingsController, themeController, libraryController, homeController,
                                                savedSearchController, localMusicController, localGameController,
                                                createController, localBookController, localMovieController,
                                                accountController)
                                // Installs the macOS menu bar (App/Edit/View/Window with real
                                // actions) before the event loop starts. NSApp ships without any
                                // menu in this stack, and native fullscreen's top-edge reveal
                                // draws the app's menu bar + traffic lights — without a menu the
                                // reveal shows nothing. plugin() init runs pre-loop on the first
                                // thread, the only safe point for Cocoa calls from app code.
                                .plugin(new MacMenubarPlugin())
                                .run(); // blocks until the window closes

                localMusicService.close();
                localBookService.close();
                localMovieService.close();
                // Closing the database checkpoints the WAL before the process exits.
                libraryService.close();

                // Standard desktop-shell exit guarantee: when the window closes, the
                // JVM must die immediately. Our IO pools (MovieController's fixed pool,
                // GameController's "van-gogh-io", HttpClient selector/dispatcher
                // internals) are all non-daemon, so without this the JVM hangs forever
                // in Threads::destroy_vm() after "Application closed" — an alive but
                // eventless zombie process. The lingering process also stalls macOS
                // teardown of a fullscreen space (the window-server race behind the
                // "screen freezes after closing from fullscreen" bug); killing the
                // process is what frees the space. Windowed close was unaffected
                // because the space tear-down doesn't wait on the process. Daemonizing
                // each pool individually was rejected: broader change, site-by-site,
                // and HttpClient internals are not ours to mark. Verified via thread
                // sampling of a hung process (Threads::destroy_vm → Monitor::wait).
                System.exit(0);
        }
}
