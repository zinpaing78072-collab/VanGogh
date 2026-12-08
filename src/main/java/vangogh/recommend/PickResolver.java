package vangogh.recommend;

import io.vavr.collection.List;
import io.vavr.control.Either;
import io.vavr.control.Option;
import vangogh.error.FetchError;
import vangogh.llm.Pick;

/**
 * Resolves model picks against one content source.
 *
 * <p>Two levels of "not a card" are kept apart: {@code Right(None)} means the
 * catalog was searched and the work is not in it (a clean miss, normal), while
 * {@code Left} means the lookup itself failed (transport/HTTP/payload). The
 * recommendation service drops {@code None} picks and only reports an error
 * when every pick errored.
 *
 * <p>Sources that can answer a whole batch in one request override
 * {@link #batchesPicks()} and {@link #resolveAll}; everything else keeps the
 * original per-pick behavior through the default below.
 */
@FunctionalInterface
public interface PickResolver<T> {

    Either<FetchError, Option<T>> resolve(Pick pick);

    /** True when {@link #resolveAll} answers the batch in one source request. */
    default boolean batchesPicks() {
        return false;
    }

    /** The batch entry point; the default keeps the per-pick behavior. */
    default List<Either<FetchError, Option<T>>> resolveAll(java.util.List<Pick> picks) {
        return List.ofAll(picks).map(this::resolve);
    }
}
