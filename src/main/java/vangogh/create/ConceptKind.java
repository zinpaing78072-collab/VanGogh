package vangogh.create;

import io.vavr.collection.List;
import io.vavr.control.Option;

/**
 * The five fixed creation templates. A kind owns its folder name and its
 * ordered field labels; the labels are the parser and prompt contract.
 *
 * <p>Order here is the shelf order the project screen paints: worlds, factions,
 * characters, storylines, conflicts.
 */
public enum ConceptKind {

    WORLD("world", "World", "Worlds", "worlds",
            List.of("Rule one", "Rule two", "Rule three", "Tension", "Key place")),
    FACTION("faction", "Faction", "Factions", "factions",
            List.of("Creed", "Method", "Leverage", "Weakness")),
    CHARACTER("character", "Character", "Characters", "characters",
            List.of("Role", "Want", "Need", "Wound", "Voice")),
    STORYLINE("storyline", "Storyline", "Storylines", "storylines",
            List.of("Premise", "Beat 1", "Beat 2", "Beat 3", "Beat 4", "Beat 5", "Turn")),
    CONFLICT("conflict", "Conflict", "Conflicts", "conflicts",
            List.of("Sides", "Stakes", "Flashpoint"));

    private final String id;
    private final String label;
    private final String plural;
    private final String folder;
    private final List<String> fields;

    ConceptKind(String id, String label, String plural, String folder, List<String> fields) {
        this.id = id;
        this.label = label;
        this.plural = plural;
        this.folder = folder;
        this.fields = fields;
    }

    public String id() {
        return id;
    }

    public String label() {
        return label;
    }

    public String plural() {
        return plural;
    }

    public String folder() {
        return folder;
    }

    /** The template's field labels, in prompt/display order. */
    public List<String> fields() {
        return fields;
    }

    public static List<ConceptKind> shelfOrder() {
        return List.of(values());
    }

    public static Option<ConceptKind> fromId(String value) {
        if (value == null) {
            return Option.none();
        }
        String normalized = value.trim().toLowerCase(java.util.Locale.ROOT);
        for (ConceptKind kind : values()) {
            if (kind.id.equals(normalized)) {
                return Option.some(kind);
            }
        }
        return Option.none();
    }

    public static Option<ConceptKind> fromFolder(String value) {
        if (value == null) {
            return Option.none();
        }
        String normalized = value.trim().toLowerCase(java.util.Locale.ROOT);
        for (ConceptKind kind : values()) {
            if (kind.folder.equals(normalized)) {
                return Option.some(kind);
            }
        }
        return Option.none();
    }
}
