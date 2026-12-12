package vangogh.create;

import io.vavr.control.Either;
import vangogh.error.FetchError;
import vangogh.llm.LlmConfig;

/**
 * The one model call a run makes. A seam, so the controller can be tested
 * without a network or a key; production is {@code LlmClient::complete}.
 */
@FunctionalInterface
public interface CreateEngine {

    Either<FetchError, String> complete(LlmConfig config, String system, String user);
}
