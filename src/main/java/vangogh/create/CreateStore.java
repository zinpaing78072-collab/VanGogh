package vangogh.create;

import io.vavr.control.Either;
import io.vavr.control.Try;
import vangogh.error.FetchError;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * The concept filesystem: {@code <root>/<Project>/<kind-folder>/<slug>.md},
 * where the root is the folder the user picked (default
 * {@code <Documents>/VanGogh}).
 *
 * <p>Markdown is the truth. There is no project metadata file and no database
 * row per project: a project is a folder that contains at least one concept,
 * and it stops being listed (without being deleted) when its last concept goes
 * away. Paths crossing this class are checked to stay inside the root.
 */
public final class CreateStore {

    private final Path root;

    public CreateStore(Path root) {
        this.root = root.toAbsolutePath().normalize();
    }

    /** The folder used when the user has not picked one. */
    public static Path defaultRoot() {
        return documents().resolve("VanGogh");
    }

    public static CreateStore defaults() {
        return new CreateStore(defaultRoot());
    }

    public Path root() {
        return root;
    }

    // ------------------------------------------------------------- projects

    /**
     * Every non-empty project folder. A folder that is not there is reported as
     * unavailable rather than as an empty list: the page has to say which folder
     * went missing instead of showing a fresh library.
     */
    public Either<StoreFailure, List<Project>> listProjects() {
        if (!Files.isDirectory(root)) {
            return Either.left(StoreFailure.unavailable());
        }
        return Try.of(() -> {
            List<Project> projects = new ArrayList<>();
            try (DirectoryStream<Path> folders = Files.newDirectoryStream(root)) {
                for (Path folder : folders) {
                    if (!Files.isDirectory(folder) || hidden(folder)) {
                        continue;
                    }
                    List<ConceptSummary> concepts = summaries(folder);
                    if (concepts.isEmpty()) {
                        continue;
                    }
                    long modified = concepts.stream()
                            .mapToLong(ConceptSummary::modified)
                            .max()
                            .orElse(Files.getLastModifiedTime(folder).toMillis());
                    projects.add(new Project(folder.getFileName().toString(), modified, concepts));
                }
            }
            projects.sort(Comparator
                    .comparingLong(Project::modified).reversed()
                    .thenComparing(Project::name, String.CASE_INSENSITIVE_ORDER));
            return List.copyOf(projects);
        }).toEither().mapLeft(StoreFailure::error);
    }

    private List<ConceptSummary> summaries(Path project) throws IOException {
        List<ConceptSummary> summaries = new ArrayList<>();
        for (ConceptKind kind : ConceptKind.values()) {
            Path folder = project.resolve(kind.folder());
            if (!Files.isDirectory(folder)) {
                continue;
            }
            try (DirectoryStream<Path> files = Files.newDirectoryStream(folder, "*.md")) {
                for (Path file : files) {
                    if (!Files.isRegularFile(file)) {
                        continue;
                    }
                    ConceptSummary summary = summary(project, kind, file);
                    if (summary != null) {
                        summaries.add(summary);
                    }
                }
            }
        }
        summaries.sort(Comparator.comparingLong(ConceptSummary::modified).reversed()
                .thenComparing(ConceptSummary::title, String.CASE_INSENSITIVE_ORDER));
        return summaries;
    }

    private ConceptSummary summary(Path project, ConceptKind kind, Path file) {
        String fallbackTitle = stem(file);
        try {
            String text = Files.readString(file, StandardCharsets.UTF_8);
            Either<StoreFailure, ParsedConcept> parsed = parse(text, kind);
            long modified = Files.getLastModifiedTime(file).toMillis();
            String path = relative(file);
            if (parsed.isLeft()) {
                return new ConceptSummary(path, kind.id(), fallbackTitle, "", 0, "", modified);
            }
            ParsedConcept concept = parsed.get();
            String title = concept.title().isBlank() ? fallbackTitle : concept.title();
            return new ConceptSummary(path, kind.id(), title, excerpt(concept),
                    concept.fields().size(), concept.created(), modified);
        } catch (IOException e) {
            return null;
        }
    }

    private static String excerpt(ParsedConcept concept) {
        if (!concept.prose().isEmpty()) {
            String first = concept.prose().get(0).trim();
            int stop = first.indexOf(". ");
            return stop > 40 ? first.substring(0, stop + 1) : first;
        }
        if (!concept.raw().isBlank()) {
            String body = concept.raw().replaceFirst("(?s)^#.*?\n", "").trim();
            return body.length() > 180 ? body.substring(0, 180) + "…" : body;
        }
        return "";
    }

    // ------------------------------------------------------------- reading

    public Either<StoreFailure, Concept> readConcept(String relativePath) {
        return Try.of(() -> read(relativePath)).toEither()
                .fold(failure -> Either.<StoreFailure, Concept>left(StoreFailure.error(failure)),
                        value -> value);
    }

    private Either<StoreFailure, Concept> read(String relativePath) throws IOException {
        io.vavr.control.Option<Path> resolved = resolve(relativePath);
        if (resolved.isEmpty()) {
            return Either.left(StoreFailure.badInput("that path is outside the concept folder"));
        }
        Path target = resolved.get();
        if (!Files.isRegularFile(target)) {
            return Either.left(StoreFailure.vanished());
        }
        Path project = target.getParent() == null ? null : target.getParent().getParent();
        ConceptKind kind = target.getParent() == null
                ? null
                : ConceptKind.fromFolder(target.getParent().getFileName().toString()).getOrNull();
        if (kind == null || project == null) {
            return Either.left(StoreFailure.badInput("that file is not inside a kind folder"));
        }
        String text = Files.readString(target, StandardCharsets.UTF_8);
        Either<StoreFailure, ParsedConcept> parsed = parse(text, kind);
        if (parsed.isLeft()) {
            return Either.left(parsed.getLeft());
        }
        ParsedConcept concept = parsed.get();
        String title = concept.title().isBlank() ? stem(target) : concept.title();
        String language = ConceptLanguage.fromId(
                ConceptParser.frontmatter(text).language()).id();
        return Either.right(new Concept(
                relative(target),
                project.getFileName().toString(),
                kind.id(),
                title,
                concept.fields(),
                concept.prose(),
                concept.raw(),
                concept.seeds(),
                concept.angle(),
                concept.created(),
                language,
                Files.getLastModifiedTime(target).toMillis()));
    }

    // ------------------------------------------------------------- writing

    /**
     * Write a freshly generated concept. A new destination name creates the
     * folder here (the first concept makes the project); a name that already
     * exists forks a {@code Name (2)} sibling. A duplicate title becomes
     * {@code Title (2)} and the filename follows.
     */
    public Either<StoreFailure, Concept> createConcept(
            ConceptKind kind,
            String destination,
            boolean existingProject,
            ParsedConcept parsed,
            List<String> seeds,
            String angle,
            String language) {
        return Try.of(() -> {
            if (!Files.isDirectory(root)) {
                throw new IllegalArgumentException("your concept folder is not available");
            }
            Path folder = existingProject
                    ? existingFolder(destination).getOrElseThrow(() ->
                            new IllegalArgumentException("that project folder is no longer here"))
                    : newProjectFolder(destination);

            String baseTitle = parsed.title().isBlank() ? "Untitled" : parsed.title().trim();
            String title = uniqueTitle(folder, baseTitle);
            Path kindFolder = folder.resolve(kind.folder());
            Files.createDirectories(kindFolder);
            Path file = freeFile(kindFolder, ConceptMarkdown.slug(title));
            String created = Instant.now().toString();
            String markdown = ConceptMarkdown.render(kind, title, parsed.fields(), parsed.prose(),
                    parsed.raw(), seeds, angle, language, created);
            atomicWrite(file, markdown);

            return new Concept(relative(file), folder.getFileName().toString(), kind.id(), title,
                    parsed.fields(), parsed.prose(), parsed.raw(), seeds, angle, created,
                    language, Files.getLastModifiedTime(file).toMillis());
        }).toEither().mapLeft(error -> error instanceof IllegalArgumentException bad
                ? StoreFailure.badInput(bad.getMessage())
                : StoreFailure.error(error));
    }

    /** Overwrite one whole artifact, guards included. */
    public Either<StoreFailure, Concept> saveConcept(SaveDraft draft) {
        return Try.of(() -> save(draft)).toEither()
                .fold(failure -> Either.<StoreFailure, Concept>left(StoreFailure.error(failure)),
                        value -> value);
    }

    private Either<StoreFailure, Concept> save(SaveDraft draft) throws IOException {
        io.vavr.control.Option<Path> resolved = resolve(draft.path());
        if (resolved.isEmpty()) {
            return Either.left(StoreFailure.badInput("that path is outside the concept folder"));
        }
        Path file = resolved.get();
        if (!Files.isRegularFile(file)) {
            return Either.left(StoreFailure.vanished());
        }
        Path parent = file.getParent();
        ConceptKind kind = parent == null ? null
                : ConceptKind.fromFolder(parent.getFileName().toString()).getOrNull();
        if (kind == null) {
            return Either.left(StoreFailure.badInput("that file is not inside a kind folder"));
        }

        long current = Files.getLastModifiedTime(file).toMillis();
        if (!draft.force() && draft.expectedModified() > 0 && current != draft.expectedModified()) {
            return Either.left(StoreFailure.conflict());
        }

        String text = Files.readString(file, StandardCharsets.UTF_8);
        Either<StoreFailure, ParsedConcept> parsed = parse(text, kind);
        if (parsed.isLeft()) {
            return Either.left(parsed.getLeft());
        }
        ParsedConcept existing = parsed.get();
        String title = draft.title().isBlank()
                ? (existing.title().isBlank() ? stem(file) : existing.title())
                : draft.title().trim();
        String created = existing.created().isBlank()
                ? Instant.now().toString()
                : existing.created();
        String language = ConceptLanguage.fromId(
                ConceptParser.frontmatter(text).language()).id();

        String markdown = ConceptMarkdown.render(kind, title, draft.fields(), draft.prose(),
                draft.raw(), existing.seeds(), existing.angle(), language, created);
        atomicWrite(file, markdown);

        return read(draft.path());
    }

    public Either<StoreFailure, String> deleteConcept(String relativePath) {
        return Try.of(() -> {
            io.vavr.control.Option<Path> resolved = resolve(relativePath);
            if (resolved.isEmpty()) {
                throw new IllegalArgumentException("that path is outside the concept folder");
            }
            if (!Files.deleteIfExists(resolved.get())) {
                return Either.<StoreFailure, String>left(StoreFailure.vanished());
            }
            // The folder is deliberately left in place; an empty project simply
            // stops being listed and the user removes it in Finder.
            return Either.<StoreFailure, String>right(relativePath);
        }).toEither()
                .mapLeft(StoreFailure::error)
                .flatMap(value -> value);
    }

    /** Absolute path for Reveal in Finder, or empty when it escapes the root. */
    public Path absolute(String relativePath) {
        return resolve(relativePath).getOrElseThrow(() ->
                new IllegalArgumentException("that path is outside the concept folder"));
    }

    private io.vavr.control.Option<Path> existingFolder(String destination) {
        if (destination == null || destination.isBlank()) {
            return io.vavr.control.Option.none();
        }
        String name = destination.trim();
        if (name.contains("/") || name.contains("\\") || name.equals(".") || name.equals("..")) {
            return io.vavr.control.Option.none();
        }
        Path folder = root.resolve(name).normalize();
        if (!folder.startsWith(root) || !Files.isDirectory(folder)) {
            return io.vavr.control.Option.none();
        }
        return io.vavr.control.Option.some(folder);
    }

    private Path newProjectFolder(String destination) throws IOException {
        String base = safeProjectName(destination);
        Path candidate = root.resolve(base);
        int n = 2;
        while (Files.exists(candidate)) {
            candidate = root.resolve(base + " (" + n + ")");
            n += 1;
        }
        Files.createDirectories(candidate);
        return candidate;
    }

    private static String safeProjectName(String destination) {
        String name = destination == null ? "" : destination.trim();
        name = name.replaceAll("[\\\\/:*?\"<>|]", "-")
                .replaceAll("\\s+", " ")
                .replaceAll("^[. ]+|[. ]+$", "");
        return name.isBlank() ? "Untitled Project" : name;
    }

    private String uniqueTitle(Path project, String base) throws IOException {
        List<String> titles = new ArrayList<>();
        for (ConceptKind kind : ConceptKind.values()) {
            Path folder = project.resolve(kind.folder());
            if (!Files.isDirectory(folder)) {
                continue;
            }
            try (DirectoryStream<Path> files = Files.newDirectoryStream(folder, "*.md")) {
                for (Path file : files) {
                    titles.add(fileTitle(file, kind));
                }
            }
        }
        String candidate = base;
        int n = 2;
        while (containsTitle(titles, candidate)) {
            candidate = base + " (" + n + ")";
            n += 1;
        }
        return candidate;
    }

    private static boolean containsTitle(List<String> titles, String candidate) {
        for (String title : titles) {
            if (title.equalsIgnoreCase(candidate)) {
                return true;
            }
        }
        return false;
    }

    private static String fileTitle(Path file, ConceptKind kind) {
        try {
            String text = Files.readString(file, StandardCharsets.UTF_8);
            Either<StoreFailure, ParsedConcept> parsed = parse(text, kind);
            if (parsed.isRight() && !parsed.get().title().isBlank()) {
                return parsed.get().title();
            }
        } catch (IOException ignored) {
            // Fall through to the filename.
        }
        return stem(file);
    }

    private static Path freeFile(Path folder, String slug) {
        Path candidate = folder.resolve(slug + ".md");
        int n = 2;
        while (Files.exists(candidate)) {
            candidate = folder.resolve(slug + "-" + n + ".md");
            n += 1;
        }
        return candidate;
    }

    private static void atomicWrite(Path file, String text) throws IOException {
        Path parent = file.getParent();
        Files.createDirectories(parent);
        Path temp = Files.createTempFile(parent, file.getFileName().toString(), ".tmp");
        Files.writeString(temp, text, StandardCharsets.UTF_8);
        try {
            Files.move(temp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (AtomicMoveNotSupportedException e) {
            Files.move(temp, file, StandardCopyOption.REPLACE_EXISTING);
        }
    }

    // --------------------------------------------------------------- paths

    private io.vavr.control.Option<Path> resolve(String relativePath) {
        if (relativePath == null || relativePath.isBlank()) {
            return io.vavr.control.Option.none();
        }
        Path target = root.resolve(relativePath.replace('\\', '/')).normalize();
        if (!target.startsWith(root)) {
            return io.vavr.control.Option.none();
        }
        return io.vavr.control.Option.some(target);
    }

    private String relative(Path file) {
        return root.relativize(file.toAbsolutePath().normalize()).toString().replace('\\', '/');
    }

    private static Either<StoreFailure, ParsedConcept> parse(String text, ConceptKind kind) {
        return ConceptParser.parse(text, kind)
                .mapLeft(error -> StoreFailure.badInput(FetchError.uiMessage(error)));
    }

    private static String stem(Path file) {
        String name = file.getFileName().toString();
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(0, dot) : name;
    }

    private static boolean hidden(Path folder) {
        return folder.getFileName() != null
                && folder.getFileName().toString().startsWith(".");
    }

    // ----------------------------------------------------------- documents

    /** The OS Documents folder; {@code -Dvangogh.documents} is the test seam. */
    static Path documents() {
        String override = System.getProperty("vangogh.documents");
        if (override != null && !override.isBlank()) {
            return Path.of(override).toAbsolutePath().normalize();
        }
        String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
        if (os.contains("win")) {
            String redirected = windowsDocuments();
            if (redirected != null && !redirected.isBlank()) {
                return Path.of(redirected);
            }
        }
        return Path.of(System.getProperty("user.home"), "Documents");
    }

    /**
     * Windows can redirect Documents (OneDrive). The shell's "Personal" folder
     * is the authoritative location; failing to read it falls back to
     * {@code ~/Documents}, which is where an unredirected profile keeps it.
     */
    private static String windowsDocuments() {
        try {
            Process process = new ProcessBuilder("reg", "query",
                    "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders",
                    "/v", "Personal").redirectErrorStream(true).start();
            String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            process.waitFor();
            for (String line : output.split("\\R")) {
                String trimmed = line.trim();
                if (!trimmed.startsWith("Personal")) {
                    continue;
                }
                int marker = trimmed.indexOf("REG_");
                if (marker < 0) {
                    continue;
                }
                int start = trimmed.indexOf("REG_SZ");
                int skip = start >= 0 ? start + "REG_SZ".length()
                        : trimmed.indexOf("REG_EXPAND_SZ") + "REG_EXPAND_SZ".length();
                String value = trimmed.substring(skip).trim();
                return expandEnv(value);
            }
        } catch (Exception ignored) {
            // Fall back to the home directory below.
        }
        return null;
    }

    private static String expandEnv(String value) {
        String text = value;
        for (String name : new String[]{"USERPROFILE", "HOMEDRIVE", "HOMEPATH", "ONEDRIVE"}) {
            String replacement = System.getenv(name);
            if (replacement != null) {
                text = text.replace("%" + name + "%", replacement);
            }
        }
        return text;
    }
}
