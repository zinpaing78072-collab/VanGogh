package vangogh.controller;

import build.krema.core.KremaCommand;
import io.vavr.concurrent.Future;
import io.vavr.control.Either;
import io.vavr.control.Option;
import vangogh.create.ActionReply;
import vangogh.create.AdjustDraft;
import vangogh.create.Concept;
import vangogh.create.ConceptKind;
import vangogh.create.ConceptParser;
import vangogh.create.ConceptReply;
import vangogh.create.ConceptRoots;
import vangogh.create.CreateDraft;
import vangogh.create.CreateEngine;
import vangogh.create.CreatePrompts;
import vangogh.create.CreateReply;
import vangogh.create.CreateStore;
import vangogh.create.ParsedConcept;
import vangogh.create.ProjectsReply;
import vangogh.create.RootReply;
import vangogh.create.SaveDraft;
import vangogh.create.StoreFailure;
import vangogh.error.FetchError;
import vangogh.llm.LlmClient;
import vangogh.llm.LlmConfig;
import vangogh.storage.CreateRootRepository;
import vangogh.storage.Database;

import java.io.IOException;
import java.nio.file.Path;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

/**
 * Create and Projects IPC.
 *
 * <p>Generation and Adjust are model calls, so those commands only kick off
 * IO-pool work and return a generation; the page drains the outcome with
 * {@code pollCreate}/{@code pollAdjust}. File listing, reading, saving,
 * deleting and revealing are small local operations and run synchronously on
 * the UI thread, the Windows Krema constraint.
 *
 * <p>The concept folder is read per command, never captured at launch: the
 * user can point Concepts at another folder while the app runs, and every
 * command must use the folder the page is showing. Files stay outside the
 * database; the one row records where they live.
 *
 * <p>The one-slot handoffs use {@link LatestResult}; this controller never
 * declares its own result slot.
 */
public class CreateController {

    private static final int IO_THREADS = 2;

    private final ConceptRoots roots;
    private final Option<CreateRootRepository> repository;
    private final CreateEngine engine;
    private final Supplier<Either<FetchError, LlmConfig>> config;
    private final ExecutorService executor;

    private final AtomicInteger createGeneration = new AtomicInteger();
    private final AtomicInteger adjustGeneration = new AtomicInteger();
    private final LatestResult<Either<FetchError, Concept>> pendingCreate = new LatestResult<>();
    private final LatestResult<Either<FetchError, Concept>> pendingAdjust = new LatestResult<>();

    /** Production: the stored folder, defaulting to Documents/VanGogh. */
    public CreateController(Database database) {
        this(ConceptRoots.persisted(new CreateRootRepository(database)),
                Option.some(new CreateRootRepository(database)),
                new LlmClient()::complete, LlmConfig::load,
                Executors.newFixedThreadPool(IO_THREADS));
    }

    /** Test seam: fixed root, stubbed model, injected config and pool. */
    CreateController(ConceptRoots roots, Option<CreateRootRepository> repository,
                     CreateEngine engine,
                     Supplier<Either<FetchError, LlmConfig>> config,
                     ExecutorService executor) {
        this.roots = roots;
        this.repository = repository;
        this.engine = engine;
        this.config = config;
        this.executor = executor;
    }

    /** A store for the folder in use right now. */
    private CreateStore store() {
        return new CreateStore(roots.current());
    }

    // ------------------------------------------------------------- projects

    /** Every folder that currently contains at least one concept. */
    @KremaCommand
    public ProjectsReply loadProjects() {
        String root = roots.current().toString();
        String fallback = CreateStore.defaultRoot().toString();
        return store().listProjects().fold(
                failure -> "unavailable".equals(failure.status())
                        ? ProjectsReply.unavailable(root, fallback)
                        : ProjectsReply.error(failure.message(), root, fallback),
                projects -> ProjectsReply.ok(root, fallback, projects));
    }

    // --------------------------------------------------------- concept folder

    /** Use the folder the user picked, after checking it can hold concepts. */
    @KremaCommand
    public RootReply chooseConceptRoot(String path) {
        Path candidate = null;
        if (path != null && !path.isBlank()) {
            try {
                candidate = Path.of(path.trim());
            } catch (RuntimeException bad) {
                return RootReply.invalid("that is not a folder path");
            }
        }
        Either<StoreFailure, Path> checked = roots.check(candidate);
        if (checked.isLeft()) {
            return RootReply.invalid(checked.getLeft().message());
        }
        Path folder = checked.get();
        Either<FetchError, Path> saved = repository
                .map(storage -> storage.set(folder))
                .getOrElse(Either.right(folder));
        return saved.fold(
                error -> RootReply.error(FetchError.uiMessage(error)),
                stored -> RootReply.ok(stored.toString(), CreateStore.defaultRoot().toString()));
    }

    /** Forget the choice: concepts go back to Documents/VanGogh. */
    @KremaCommand
    public RootReply useDefaultConceptRoot() {
        Path fallback = CreateStore.defaultRoot();
        if (repository.isDefined()) {
            Either<FetchError, Integer> cleared = repository.get().clear();
            if (cleared.isLeft()) {
                return RootReply.error(FetchError.uiMessage(cleared.getLeft()));
            }
        }
        return RootReply.ok(fallback.toString(), fallback.toString());
    }

    // ------------------------------------------------------------ generation

    /** Kick off one model call and return its generation at once. */
    @KremaCommand
    public int requestCreate(CreateDraft draft) {
        int generation = createGeneration.incrementAndGet();
        pendingCreate.clear();
        // The run belongs to the folder it started in: a folder switch while the
        // model is running must not move the result into another tree.
        CreateStore store = store();
        Future.of(executor, () -> generate(draft, store))
                .onComplete(result -> pendingCreate.park(generation,
                        result.isFailure()
                                ? Either.left(new FetchError.Transport(
                                        "concept generation", result.getCause()))
                                : result.get()));
        return generation;
    }

    /** The generation drain: pending / done / error / superseded. */
    @KremaCommand
    public CreateReply pollCreate(int generation) {
        if (createGeneration.get() > generation) {
            return new CreateReply(generation, "superseded", null, null);
        }
        return pendingCreate.take(generation).fold(
                () -> new CreateReply(generation, "pending", null, null),
                either -> either.fold(
                        error -> new CreateReply(
                                generation, "error", FetchError.uiMessage(error), null),
                        concept -> new CreateReply(generation, "done", null, concept)));
    }

    private Either<FetchError, Concept> generate(CreateDraft draft, CreateStore store) {
        Option<ConceptKind> kind = ConceptKind.fromId(draft.kind());
        if (kind.isEmpty()) {
            return Either.left(new FetchError.BadInput("template", "choose one of the five templates"));
        }
        if (draft.seeds().isEmpty()) {
            return Either.left(new FetchError.BadInput("seeds", "add at least one seed"));
        }
        if (draft.destination().isBlank()) {
            return Either.left(new FetchError.BadInput("destination", "choose a project"));
        }

        return config.get().flatMap(settings ->
                engine.complete(settings, CreatePrompts.system(kind.get(), draft.language()),
                                CreatePrompts.user(draft, kind.get()))
                        .flatMap(reply -> ConceptParser.parse(reply, kind.get())
                                .mapLeft(error -> error))
                        .flatMap(parsed -> store.createConcept(
                                kind.get(), draft.destination(), draft.existingProject(),
                                parsed,
                                draft.seeds().stream().map(seed -> seed.provenance()).toList(),
                                draft.angle(), draft.language())
                                .mapLeft(CreateController::asFetchError)));
    }

    // ----------------------------------------------------------------- adjust

    /** Kick off one Adjust rewrite and return its generation at once. */
    @KremaCommand
    public int requestAdjust(AdjustDraft draft) {
        int generation = adjustGeneration.incrementAndGet();
        pendingAdjust.clear();
        Future.of(executor, () -> adjust(draft))
                .onComplete(result -> pendingAdjust.park(generation,
                        result.isFailure()
                                ? Either.left(new FetchError.Transport("concept adjustment",
                                        result.getCause()))
                                : result.get()));
        return generation;
    }

    @KremaCommand
    public CreateReply pollAdjust(int generation) {
        if (adjustGeneration.get() > generation) {
            return new CreateReply(generation, "superseded", null, null);
        }
        return pendingAdjust.take(generation).fold(
                () -> new CreateReply(generation, "pending", null, null),
                either -> either.fold(
                        error -> new CreateReply(
                                generation, "error", FetchError.uiMessage(error), null),
                        concept -> new CreateReply(generation, "done", null, concept)));
    }

    private Either<FetchError, Concept> adjust(AdjustDraft draft) {
        if (draft.path().isBlank()) {
            return Either.left(new FetchError.BadInput("concept", "no file to adjust"));
        }
        if (draft.note().isBlank()) {
            return Either.left(new FetchError.BadInput("adjust", "write what to change"));
        }

        CreateStore store = store();
        return store.readConcept(draft.path())
                .mapLeft(CreateController::asFetchError)
                .flatMap(concept -> {
                    Option<ConceptKind> kind = ConceptKind.fromId(concept.kind());
                    if (kind.isEmpty()) {
                        return Either.left(new FetchError.BadInput(
                                "concept", "the file has no known template"));
                    }
                    return config.get().flatMap(settings ->
                            engine.complete(settings,
                                            CreatePrompts.adjustSystem(kind.get(), concept.language()),
                                            CreatePrompts.adjustUser(concept, draft.note()))
                                    .flatMap(reply -> ConceptParser.parse(reply, kind.get())
                                            .mapLeft(error -> error))
                                    .flatMap(parsed -> overwrite(concept, parsed, store)));
                });
    }

    /** Adjust overwrites the file and keeps no history. */
    private Either<FetchError, Concept> overwrite(Concept concept, ParsedConcept parsed,
                                                 CreateStore store) {
        SaveDraft save = new SaveDraft(
                concept.path(),
                parsed.title().isBlank() ? concept.title() : parsed.title(),
                parsed.fields(),
                parsed.prose(),
                parsed.raw(),
                0,
                true);
        return store.saveConcept(save).mapLeft(CreateController::asFetchError);
    }

    // ------------------------------------------------------------ local files

    @KremaCommand
    public ConceptReply loadConcept(String path) {
        return store().readConcept(path).fold(
                failure -> new ConceptReply(failure.status(), failure.message(), null),
                concept -> new ConceptReply("ok", null, concept));
    }

    @KremaCommand
    public ConceptReply saveConcept(SaveDraft draft) {
        return store().saveConcept(draft).fold(
                failure -> new ConceptReply(failure.status(), failure.message(), null),
                concept -> new ConceptReply("ok", null, concept));
    }

    @KremaCommand
    public ActionReply deleteConcept(String path) {
        return store().deleteConcept(path).fold(
                failure -> new ActionReply(failure.status(), failure.message(), path),
                deleted -> new ActionReply("ok", null, path));
    }

    /** Reveal the file in the OS file manager; a no-op on a vanished path. */
    @KremaCommand
    public ActionReply revealConcept(String path) {
        try {
            Path file = store().absolute(path);
            String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
            List<String> command;
            if (os.contains("mac")) {
                command = List.of("open", "-R", file.toString());
            } else if (os.contains("win")) {
                command = List.of("explorer", "/select," + file);
            } else {
                command = List.of("xdg-open", file.getParent().toString());
            }
            new ProcessBuilder(command).start();
            return new ActionReply("ok", null, path);
        } catch (Exception error) {
            return new ActionReply("error", error.getMessage(), path);
        }
    }

    private static FetchError asFetchError(StoreFailure failure) {
        if ("error".equals(failure.status())) {
            return new FetchError.Storage("concept file", new IOException(failure.message()));
        }
        return new FetchError.BadInput("concept", failure.message());
    }
}
