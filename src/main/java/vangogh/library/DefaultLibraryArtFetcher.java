package vangogh.library;

import io.vavr.control.Option;
import vangogh.book.OpenLibraryBookService;
import vangogh.game.GameService;
import vangogh.game.IgdbGameService;
import vangogh.movie.TmdbMovieService;
import vangogh.music.GeniusMusicService;
import vangogh.net.ApiKeys;

/**
 * Routes a saved item's artwork URL to the same failover fetcher its browse
 * slice uses — TMDB posters through the wsrv proxy, IGDB covers, Genius
 * covers and Open Library covers. Reusing the services keeps the proxy
 * preference marker and the per-service image cache shared.
 */
public final class DefaultLibraryArtFetcher implements LibraryArtFetcher {

    private final TmdbMovieService movies;
    private final GameService games;
    private final GeniusMusicService music;
    private final OpenLibraryBookService books;

    public DefaultLibraryArtFetcher() {
        this(new TmdbMovieService(ApiKeys.tmdb()),
                new IgdbGameService(ApiKeys.igdbClientId(), ApiKeys.igdbClientSecret()),
                new GeniusMusicService(),
                new OpenLibraryBookService());
    }

    DefaultLibraryArtFetcher(TmdbMovieService movies, GameService games,
                             GeniusMusicService music, OpenLibraryBookService books) {
        this.movies = movies;
        this.games = games;
        this.music = music;
        this.books = books;
    }

    @Override
    public Option<String> fetch(String form, String artUrl) {
        if (artUrl == null || artUrl.isBlank()) {
            return Option.none();
        }
        return switch (form) {
            case "movie" -> movies.posterDataUri(artUrl);
            case "game" -> games.posterDataUri(artUrl);
            case "music" -> music.posterDataUri(artUrl);
            case "book" -> books.coverDataUri(artUrl);
            default -> Option.none();
        };
    }
}
