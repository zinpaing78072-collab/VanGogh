package vangogh.create;

import io.vavr.control.Either;
import vangogh.error.FetchError;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Tolerant parser for a concept file.
 *
 * <p>A label may be bold ({@code - **Role** — ...}) or plain ({@code Role: ...}),
 * separated by an em dash, en dash, colon or a line break, in any order and
 * any case. Only the active template's labels count; an unknown label is
 * ignored rather than shown. A missing label is not an error — the page paints
 * an empty editable slot for it.
 *
 * <p>When no template label is recognised but the body is non-empty, the whole
 * body becomes editable raw Markdown. Only a file with neither a recognised
 * field nor a body is an error.
 */
public final class ConceptParser {

    /** {@code - **Role** — value}, with an optional list bullet. */
    private static final Pattern BOLD_LABEL = Pattern.compile(
            "^\\s*(?:[-*+]\\s+)?\\*\\*(.+?)\\*\\*\\s*(?:[—–:-]\\s*)?(.*)$");

    /** {@code Role: value}, {@code Role — value}, {@code Role – value}. */
    private static final Pattern PLAIN_LABEL = Pattern.compile(
            "^\\s*([A-Za-z][A-Za-z0-9 '’/]*?)\\s*(?:[—–:])\\s*(.+)$");

    /** A bold label alone on its line; the next non-blank line is its value. */
    private static final Pattern BOLD_LABEL_ONLY = Pattern.compile(
            "^\\s*(?:[-*+]\\s+)?\\*\\*(.+?)\\*\\*\\s*$");

    /** A plain label alone on its line. */
    private static final Pattern PLAIN_LABEL_ONLY = Pattern.compile(
            "^\\s*([A-Za-z][A-Za-z0-9 '’/]*?)\\s*$");

    private ConceptParser() {
    }

    public static Either<FetchError, ParsedConcept> parse(String markdown, ConceptKind kind) {
        if (markdown == null || markdown.isBlank()) {
            return Either.left(new FetchError.BadInput(
                    "concept", "the file has neither a recognised field nor a body"));
        }

        String text = markdown.replace("\r\n", "\n").replace('\r', '\n');
        Frontmatter front = frontmatter(text);
        String body = front.body();

        List<ConceptField> fields = new ArrayList<>();
        List<String> prose = new ArrayList<>();
        StringBuilder paragraph = new StringBuilder();
        String title = "";

        String[] lines = body.split("\n", -1);
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            String trimmed = line.trim();

            if (title.isEmpty() && trimmed.startsWith("# ")) {
                title = trimmed.substring(2).trim();
                continue;
            }
            if (trimmed.startsWith("# ") && trimmed.length() > 2) {
                // A second heading is prose, not the concept title.
            }
            if (trimmed.isEmpty()) {
                flush(paragraph, prose);
                continue;
            }

            Matcher bold = BOLD_LABEL.matcher(line);
            String label = null;
            String value = null;

            if (bold.matches()) {
                label = cleanLabel(bold.group(1));
                value = bold.group(2).trim();
            } else {
                Matcher bone = BOLD_LABEL_ONLY.matcher(line);
                Matcher plain = PLAIN_LABEL.matcher(line);
                Matcher ponly = PLAIN_LABEL_ONLY.matcher(line);
                if (bone.matches()) {
                    label = cleanLabel(bone.group(1));
                } else if (plain.matches()) {
                    label = cleanLabel(plain.group(1));
                    value = plain.group(2).trim();
                } else if (ponly.matches() && isField(kind, cleanLabel(ponly.group(1)))) {
                    label = cleanLabel(ponly.group(1));
                }
            }

            if (label != null) {
                if (!isField(kind, label)) {
                    // Unknown labels are ignored, never shown as prose.
                    continue;
                }
                if (value == null || value.isEmpty()) {
                    // The value starts on the next non-blank line. Stop at a
                    // blank line, another label, or the end of the file.
                    value = "";
                    int next = i + 1;
                    while (next < lines.length && lines[next].trim().isEmpty()) {
                        next++;
                    }
                    if (next < lines.length && !looksLikeLabel(lines[next], kind)) {
                        value = lines[next].trim();
                        i = next;
                    }
                }
                fields.add(new ConceptField(canonicalLabel(kind, label), value));
                continue;
            }

            paragraph.append(paragraph.isEmpty() ? trimmed : " " + trimmed);
        }
        flush(paragraph, prose);

        if (fields.isEmpty()) {
            String raw = body.trim();
            String withoutTitle = body.replaceFirst("(?m)^\\s*#\\s+.*\\n?", "").trim();
            if (withoutTitle.isEmpty()) {
                return Either.left(new FetchError.BadInput(
                        "concept", "the file has neither a recognised field nor a body"));
            }
            return Either.right(new ParsedConcept(
                    title, List.of(), List.of(), raw,
                    front.seeds(), front.angle(), front.created()));
        }

        return Either.right(new ParsedConcept(
                title, fields, prose, "", front.seeds(), front.angle(), front.created()));
    }

    private static void flush(StringBuilder paragraph, List<String> prose) {
        if (!paragraph.isEmpty()) {
            prose.add(paragraph.toString().trim());
            paragraph.setLength(0);
        }
    }

    private static boolean looksLikeLabel(String line, ConceptKind kind) {
        String trimmed = line.trim();
        Matcher bold = BOLD_LABEL.matcher(trimmed);
        if (bold.matches() && isField(kind, cleanLabel(bold.group(1)))) {
            return true;
        }
        Matcher bone = BOLD_LABEL_ONLY.matcher(trimmed);
        if (bone.matches() && isField(kind, cleanLabel(bone.group(1)))) {
            return true;
        }
        Matcher plain = PLAIN_LABEL.matcher(trimmed);
        return plain.matches() && isField(kind, cleanLabel(plain.group(1)));
    }

    private static boolean isField(ConceptKind kind, String label) {
        if (label == null) {
            return false;
        }
        for (String field : kind.fields()) {
            if (field.equalsIgnoreCase(label)) {
                return true;
            }
        }
        return false;
    }

    private static String canonicalLabel(ConceptKind kind, String label) {
        for (String field : kind.fields()) {
            if (field.equalsIgnoreCase(label)) {
                return field;
            }
        }
        return label;
    }

    /** Strips bold residue and trailing punctuation from a matched label. */
    private static String cleanLabel(String raw) {
        String label = raw == null ? "" : raw.trim();
        while (label.endsWith(":") || label.endsWith("—") || label.endsWith("–")) {
            label = label.substring(0, label.length() - 1).trim();
        }
        return label.trim();
    }

    // ----------------------------------------------------------- frontmatter

    record Frontmatter(List<String> seeds, String angle, String created, String language,
                       String body) {
        Frontmatter {
            seeds = seeds == null ? List.of() : List.copyOf(seeds);
            angle = angle == null ? "" : angle;
            created = created == null ? "" : created;
            language = language == null ? "" : language;
            body = body == null ? "" : body;
        }
    }

    static Frontmatter frontmatter(String text) {
        String[] lines = text.split("\n", -1);
        if (lines.length < 2 || !lines[0].trim().equals("---")) {
            return new Frontmatter(List.of(), "", "", "", text);
        }
        int end = -1;
        for (int i = 1; i < lines.length; i++) {
            if (lines[i].trim().equals("---")) {
                end = i;
                break;
            }
        }
        if (end < 0) {
            return new Frontmatter(List.of(), "", "", "", text);
        }

        List<String> seeds = List.of();
        String angle = "";
        String created = "";
        String language = "";
        for (int i = 1; i < end; i++) {
            String line = lines[i].trim();
            int colon = line.indexOf(':');
            if (colon <= 0) {
                continue;
            }
            String key = line.substring(0, colon).trim().toLowerCase(Locale.ROOT);
            String value = line.substring(colon + 1).trim();
            switch (key) {
                case "seeds" -> seeds = parseSeeds(value);
                case "angle" -> angle = unquote(value);
                case "created" -> created = unquote(value);
                case "lang", "language" -> language = unquote(value);
                default -> {
                    // Unknown frontmatter keys are tolerated and dropped.
                }
            }
        }

        StringBuilder body = new StringBuilder();
        for (int i = end + 1; i < lines.length; i++) {
            if (body.length() > 0) {
                body.append('\n');
            }
            body.append(lines[i]);
        }
        return new Frontmatter(seeds, angle, created, language, body.toString());
    }

    private static List<String> parseSeeds(String value) {
        String text = value.trim();
        if (text.startsWith("[") && text.endsWith("]")) {
            text = text.substring(1, text.length() - 1);
        }
        if (text.isBlank()) {
            return List.of();
        }
        List<String> seeds = new ArrayList<>();
        for (String part : splitTopLevel(text)) {
            String seed = unquote(part.trim());
            if (!seed.isBlank()) {
                seeds.add(seed);
            }
        }
        return List.copyOf(seeds);
    }

    /** Comma splitter that keeps commas inside single or double quotes. */
    private static List<String> splitTopLevel(String text) {
        List<String> parts = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        char quote = 0;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (quote != 0) {
                current.append(c);
                if (c == quote) {
                    quote = 0;
                }
            } else if (c == '"' || c == '\'') {
                quote = c;
                current.append(c);
            } else if (c == ',') {
                parts.add(current.toString());
                current.setLength(0);
            } else {
                current.append(c);
            }
        }
        parts.add(current.toString());
        return parts;
    }

    private static String unquote(String value) {
        String text = value.trim();
        if (text.length() >= 2) {
            char first = text.charAt(0);
            char last = text.charAt(text.length() - 1);
            if ((first == '"' && last == '"') || (first == '\'' && last == '\'')) {
                text = text.substring(1, text.length() - 1);
            }
        }
        return text.replace("\\\"", "\"").replace("\\'", "'");
    }
}
