package vangogh.game;

import io.vavr.control.Either;
import io.vavr.control.Option;
import vangogh.error.FetchError;
import vangogh.recommend.PickResolver;

/**
 * The game form's source seam. Production wires {@link IgdbGameService};
 * {@link TgdbGameService} still implements the same contract (and its tests
 * keep exercising it), so the controller and the library artwork fetcher do
 * not care which catalogue answered.
 *
 * <p>Everything network-facing returns a value: {@code Either} for the fetch
 * spine, {@code Option} for artwork that may legitimately be missing.
 */
public interface GameService {

    Either<FetchError, java.util.List<Game>> fetchTrending();

    Either<FetchError, java.util.List<Game>> searchGames(String query);

    Either<FetchError, GameDetail> gameDetail(int gameId);

    Option<String> posterDataUri(String posterUrl);

    Option<String> detailImageDataUri(String imageUrl);

    PickResolver<Game> resolver();
}
