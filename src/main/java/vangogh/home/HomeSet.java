package vangogh.home;

import com.fasterxml.jackson.databind.JsonNode;

import java.util.List;

/**
 * The cached Home recommendation set: four rows of real card records plus the
 * seeds the set was built from.
 *
 * <p>{@code rows} is the page's own JSON (one array per form), not a Java
 * record hierarchy: the four content forms have different card shapes, and the
 * set is written by the page and read back verbatim. Keeping it a
 * {@link JsonNode} means a source record can gain a field without a storage
 * migration.
 *
 * <p>{@code version} guards the shape. A file with a different version is
 * treated as unreadable and the shipped sample is used instead, so an old or
 * hand-edited file cannot crash the launch screen.
 */
public record HomeSet(int version, String builtAt, List<Seed> seeds, JsonNode rows) {

    public static final int VERSION = 1;

    public static final List<String> FORMS = List.of("movie", "music", "book", "game");

    /** One saved item the set was inspired by; {@code sub} is its creator. */
    public record Seed(String form, String title, String sub) {}

    public HomeSet {
        seeds = seeds == null ? List.of() : List.copyOf(seeds);
    }

    /** A set is usable only when every form has a row array. */
    public boolean hasEveryForm() {
        return rows != null
                && FORMS.stream().allMatch(form -> rows.path(form).isArray());
    }

    /** The stored shape, with the current version stamped on. */
    public HomeSet normalized() {
        return new HomeSet(VERSION, builtAt == null ? "" : builtAt, seeds, rows);
    }
}
