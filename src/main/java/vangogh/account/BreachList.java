package vangogh.account;

import io.vavr.collection.HashSet;
import io.vavr.collection.Set;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * The shipped list of the most common passwords, used to reject a password
 * that has already appeared in every breach. The list is a committed classpath
 * resource, so a check never touches the network.
 *
 * <p>Provenance: SecLists {@code 10-million-password-list-top-10000.txt} at
 * commit {@code 2d5dc75}, fetched 2026-12-07, 10,000 lines, SHA-256
 * {@code 0279e0e7d854dc40460db18a7cf2e09fb661837dc0ae7d3b8dc6e783ba5d84b4}.
 * SecLists is MIT-licensed. The pin exists so a truncated or hand-edited list
 * is visible in review rather than silently weakening the check.
 *
 * <p>Entries are lowercased while loading; {@link #contains} lowercases the
 * candidate too, so the comparison is case-insensitive. The bundled instance
 * is read once on first use.
 */
public final class BreachList {

    private static final String RESOURCE = "/account/common-passwords.txt";

    private static volatile BreachList bundled;

    private final Set<String> entries;

    BreachList(String resource) {
        this.entries = load(resource);
    }

    /**
     * The list committed with the app, read once per JVM. A failed read throws
     * {@link IllegalStateException} directly and caches nothing, so later calls
     * retry and report the same error type.
     */
    public static BreachList bundled() {
        BreachList list = bundled;
        if (list == null) {
            synchronized (BreachList.class) {
                list = bundled;
                if (list == null) {
                    list = new BreachList(RESOURCE);
                    bundled = list;
                }
            }
        }
        return list;
    }

    /** Whether the password (compared case-insensitively) is on the list. */
    public boolean contains(String password) {
        return password != null && entries.contains(password.toLowerCase(Locale.ROOT));
    }

    /** How many distinct entries the list holds. */
    public int size() {
        return entries.size();
    }

    private static Set<String> load(String resource) {
        try (InputStream in = BreachList.class.getResourceAsStream(resource)) {
            if (in == null) {
                throw new IllegalStateException("missing resource " + resource);
            }
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(in, StandardCharsets.UTF_8))) {
                Set<String> loaded = HashSet.empty();
                String line;
                while ((line = reader.readLine()) != null) {
                    if (!line.isEmpty()) {
                        loaded = loaded.add(line.toLowerCase(Locale.ROOT));
                    }
                }
                return loaded;
            }
        } catch (IOException e) {
            throw new IllegalStateException("unreadable resource " + resource, e);
        }
    }
}
