package vangogh.controller;

import io.vavr.control.Either;
import io.vavr.control.Option;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.create.ConceptRoots;
import vangogh.create.ConceptSeed;
import vangogh.create.CreateDraft;
import vangogh.create.CreateEngine;
import vangogh.create.CreateReply;
import vangogh.create.CreateStore;
import vangogh.create.RootReply;
import vangogh.error.FetchError;
import vangogh.llm.LlmConfig;
import vangogh.storage.CreateRootRepository;
import vangogh.storage.Database;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

class CreateControllerTest {

    @TempDir
    Path root;

    @TempDir
    Path temp;

    private final ExecutorService executor = Executors.newFixedThreadPool(2);

    @AfterEach
    void stopExecutor() {
        executor.shutdownNow();
    }

    private static final LlmConfig CONFIG =
            new LlmConfig("http://localhost", "test-key", "test-model", 30, 10, 0.7);

    private static final String REPLY = """
            # Mira Voss, the Water Auditor

            - **Role** — Keeper of the city's ration ledger.
            - **Want** — To keep the numbers honest.
            - **Need** — To admit the ledger is a lie.
            - **Wound** — Her mother's name was struck from it.
            - **Voice** — Precise, dry.

            Mira has spent nineteen years checking a river against a book.

            She keeps her mother's page folded inside the cover.
            """;

    private CreateController controller(CreateEngine engine, AtomicReference<String> seenSystem) {
        CreateEngine wrapped = (config, system, user) -> {
            if (seenSystem != null) seenSystem.set(system);
            return engine.complete(config, system, user);
        };
        Supplier<Either<FetchError, LlmConfig>> config = () -> Either.right(CONFIG);
        return new CreateController(ConceptRoots.fixed(root), Option.none(), wrapped, config, executor);
    }

    /** A controller whose folder choice is stored, as in production. */
    private CreateController persisted(Database database, CreateEngine engine) {
        CreateRootRepository repository = new CreateRootRepository(database);
        Supplier<Either<FetchError, LlmConfig>> config = () -> Either.right(CONFIG);
        return new CreateController(ConceptRoots.persisted(repository), Option.some(repository),
                engine, config, executor);
    }

    @Test
    void generatesOneConceptAndWritesItBeforeTheDrainReportsDone() throws Exception {
        AtomicReference<String> system = new AtomicReference<>();
        CreateController controller = controller((config, sys, user) -> Either.right(REPLY), system);

        CreateDraft draft = new CreateDraft("character",
                java.util.List.of(ConceptSeed.typed("A flooded archive")),
                "Keep it dry", "en", "Field Notes", false);

        int generation = controller.requestCreate(draft);
        CreateReply reply = awaitCreate(controller, generation);

        assertEquals("done", reply.status());
        assertNotNull(reply.concept());
        assertEquals("Field Notes/characters/mira-voss-the-water-auditor.md", reply.concept().path());
        assertTrue(Files.isRegularFile(root.resolve(reply.concept().path())));
        assertEquals(1, controller.loadProjects().projects().size());
        assertTrue(system.get().contains("Role"));
        assertTrue(system.get().contains("250-350"));
    }

    @Test
    void aFailedModelCallKeepsTheInputsAndReportsInline() throws Exception {
        CreateController controller = controller((config, sys, user) ->
                Either.left(new FetchError.BadInput("AI", "rate-limited")), null);

        CreateDraft draft = new CreateDraft("character",
                java.util.List.of(ConceptSeed.typed("A flooded archive")),
                "", "en", "Field Notes", false);

        CreateReply reply = awaitCreate(controller, controller.requestCreate(draft));

        assertEquals("error", reply.status());
        assertTrue(reply.error().contains("rate-limited"));
        assertTrue(controller.loadProjects().projects().isEmpty());
    }

    @Test
    void adjustOverwritesInPlaceAndKeepsProvenance() throws Exception {
        AtomicReference<String> system = new AtomicReference<>();
        CreateController controller = controller((config, sys, user) -> Either.right(REPLY), system);

        CreateDraft draft = new CreateDraft("character",
                java.util.List.of(ConceptSeed.typed("A flooded archive")),
                "Keep it dry", "en", "Field Notes", false);
        CreateReply created = awaitCreate(controller, controller.requestCreate(draft));
        String path = created.concept().path();

        String adjusted = REPLY.replace("Precise, dry.", "Precise, dry, and very tired.");
        CreateController adjuster = controller((config, sys, user) -> Either.right(adjusted), null);
        CreateReply reply = awaitAdjust(adjuster, adjuster.requestAdjust(
                new vangogh.create.AdjustDraft(path, "Make the voice more tired.")));

        assertEquals("done", reply.status());
        String markdown = Files.readString(root.resolve(path));
        assertTrue(markdown.contains("very tired"));
        assertTrue(markdown.contains("seeds: [A flooded archive]"));
        assertTrue(markdown.contains("angle: Keep it dry"));
    }

    @Test
    void aBurmeseRunAsksForEnglishNamesAndLabelsAndRecordsTheLanguage() throws Exception {
        AtomicReference<String> system = new AtomicReference<>();
        CreateController controller = controller((config, sys, user) -> Either.right(REPLY), system);

        CreateDraft draft = new CreateDraft("character",
                java.util.List.of(ConceptSeed.typed("A flooded archive")),
                "", "my", "Field Notes", false);

        CreateReply reply = awaitCreate(controller, controller.requestCreate(draft));

        assertEquals("done", reply.status());
        assertEquals("my", reply.concept().language());
        assertTrue(system.get().contains("Myanmar script"));
        assertTrue(system.get().contains("Latin script"));
        assertTrue(system.get().contains("- Role"));
        String markdown = Files.readString(root.resolve(reply.concept().path()));
        assertTrue(markdown.contains("lang: my"));
    }

    @Test
    void adjustFollowsTheLanguageTheFileRecords() throws Exception {
        CreateController creator = controller((config, sys, user) -> Either.right(REPLY), null);
        CreateDraft draft = new CreateDraft("character",
                java.util.List.of(ConceptSeed.typed("A flooded archive")),
                "", "my", "Field Notes", false);
        String path = awaitCreate(creator, creator.requestCreate(draft)).concept().path();

        AtomicReference<String> system = new AtomicReference<>();
        CreateController adjuster = controller((config, sys, user) -> Either.right(REPLY), system);
        CreateReply reply = awaitAdjust(adjuster, adjuster.requestAdjust(
                new vangogh.create.AdjustDraft(path, "Make the voice more tired.")));

        assertEquals("done", reply.status());
        assertEquals("my", reply.concept().language());
        assertTrue(system.get().contains("Myanmar script"));
        assertTrue(system.get().contains("adjustment"));
    }

    @Test
    void loadProjectsReportsTheRootAndEmptyList() {
        CreateController controller = controller((config, sys, user) -> Either.right(REPLY), null);
        assertEquals("ok", controller.loadProjects().status());
        assertEquals(root.toAbsolutePath().normalize().toString(), controller.loadProjects().root());
    }

    @Test
    void aPickedFolderThatIsNotThereIsRefusedAndTheListStays() {
        CreateController controller = controller((config, sys, user) -> Either.right(REPLY), null);

        RootReply refused = controller.chooseConceptRoot(root.resolve("missing").toString());

        assertEquals("invalid", refused.status());
        assertEquals("that is not a folder", refused.error());
        assertEquals(root.toAbsolutePath().normalize().toString(), controller.loadProjects().root());
        assertEquals("ok", controller.loadProjects().status());
    }

    @Test
    void aChosenFolderIsRememberedAndItsProjectsAreListed() throws Exception {
        try (Database database = Database.open(temp.resolve("roots.db"))) {
            CreateController controller = persisted(database, (config, sys, user) -> Either.right(REPLY));
            Path vault = Files.createDirectories(temp.resolve("Vault"));
            Path kinds = Files.createDirectories(vault.resolve("Ashfall/characters"));
            Files.writeString(kinds.resolve("mira-voss.md"),
                    "# Mira Voss\n\nShe counted the river.\n");

            RootReply chosen = controller.chooseConceptRoot(vault.toString());

            assertEquals("ok", chosen.status());
            assertEquals(vault.toString(), chosen.root());
            assertEquals(CreateStore.defaultRoot().toString(), chosen.defaultRoot());

            var projects = controller.loadProjects();
            assertEquals("ok", projects.status());
            assertEquals(vault.toString(), projects.root());
            assertEquals(1, projects.projects().size());
            assertEquals("Ashfall", projects.projects().get(0).name());
        }
    }

    @Test
    void aChosenFolderThatDisappearsIsReportedAsUnavailable() throws Exception {
        try (Database database = Database.open(temp.resolve("roots.db"))) {
            CreateController controller = persisted(database, (config, sys, user) -> Either.right(REPLY));
            Path vault = Files.createDirectories(temp.resolve("Vault"));
            Files.createDirectories(vault.resolve("Ashfall/characters"));
            assertEquals("ok", controller.chooseConceptRoot(vault.toString()).status());

            try (var walk = Files.walk(vault)) {
                for (Path path : walk.sorted(Comparator.reverseOrder()).toList()) {
                    Files.deleteIfExists(path);
                }
            }

            var gone = controller.loadProjects();
            assertEquals("unavailable", gone.status());
            assertEquals(vault.toString(), gone.root());
            assertEquals(CreateStore.defaultRoot().toString(), gone.defaultRoot());
        }
    }

    @Test
    void usingTheDefaultForgetsTheChosenFolder() throws Exception {
        try (Database database = Database.open(temp.resolve("roots.db"))) {
            CreateController controller = persisted(database, (config, sys, user) -> Either.right(REPLY));
            Path vault = Files.createDirectories(temp.resolve("Vault"));
            controller.chooseConceptRoot(vault.toString());

            RootReply fallback = controller.useDefaultConceptRoot();

            assertEquals("ok", fallback.status());
            assertEquals(CreateStore.defaultRoot().toString(), fallback.root());
            assertEquals(CreateStore.defaultRoot().toString(), controller.loadProjects().root());
        }
    }

    private CreateReply awaitCreate(CreateController controller, int generation) throws Exception {
        for (int i = 0; i < 300; i++) {
            CreateReply reply = controller.pollCreate(generation);
            if (!"pending".equals(reply.status())) return reply;
            Thread.sleep(10);
        }
        fail("create drain never completed");
        return null;
    }

    private CreateReply awaitAdjust(CreateController controller, int generation) throws Exception {
        for (int i = 0; i < 300; i++) {
            CreateReply reply = controller.pollAdjust(generation);
            if (!"pending".equals(reply.status())) return reply;
            Thread.sleep(10);
        }
        fail("adjust drain never completed");
        return null;
    }
}
