package vangogh.localgames;

import io.vavr.control.Option;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.stream.Stream;

/**
 * Reads a Windows {@code .lnk}'s target without asking the shell.
 *
 * <p>A dropped shortcut is the user's chosen launcher, but a shortcut itself
 * exits as soon as Windows resolves it, which would leave playtime tracking
 * with nothing to watch. The target path is stored instead when the link names
 * one (the usual {@code LinkInfo} local base path, a relative path, or the
 * environment-variable block). When the link only carries an opaque ID list,
 * the shortcut is kept and launched through the shell.
 *
 * <p>Parsing is bounded to a small file and never throws: an unreadable or
 * malformed link simply has no target.
 */
final class GameShortcut {

    private static final int HEADER_SIZE = 0x4C;

    private static final int HAS_TARGET_ID_LIST = 0x1;
    private static final int HAS_LINK_INFO = 0x2;
    private static final int HAS_NAME = 0x4;
    private static final int HAS_RELATIVE_PATH = 0x8;
    private static final int HAS_WORKING_DIR = 0x10;
    private static final int HAS_ARGUMENTS = 0x20;
    private static final int HAS_ICON_LOCATION = 0x40;
    private static final int IS_UNICODE = 0x80;

    private static final int VOLUME_ID_AND_LOCAL_BASE_PATH = 0x1;
    private static final int ENVIRONMENT_VARIABLE_BLOCK = 0xA0000001;

    private static final int MAX_BYTES = 512 * 1024;
    private static final int MAX_SEARCH_ENTRIES = 3_000;

    private GameShortcut() {
    }

    /** The target a shortcut names, when the file is readable and names one. */
    static Option<Path> target(Path shortcut) {
        try {
            if (shortcut == null || !Files.isRegularFile(shortcut)
                    || Files.size(shortcut) > MAX_BYTES) {
                return Option.none();
            }
            return Option.of(parse(Files.readAllBytes(shortcut), shortcut));
        } catch (IOException | RuntimeException unreadable) {
            return Option.none();
        }
    }

    /**
     * A dropped file with no path: look for a file of this name in the usual
     * shortcut places (desktop and Start Menu), best guess first. Only used
     * when the webview cannot tell us where the drop came from.
     */
    static Option<String> findKnown(String fileName) {
        String wanted = baseName(fileName);
        if (!GameInstall.isWindows() || wanted.isEmpty()) {
            return Option.none();
        }
        for (Path root : knownRoots()) {
            Option<String> found = search(root, wanted);
            if (found.isDefined()) {
                return found;
            }
        }
        return Option.none();
    }

    // ------------------------------------------------------------------ parse

    private static Path parse(byte[] bytes, Path shortcut) {
        if (bytes.length < HEADER_SIZE || u32(bytes, 0) != HEADER_SIZE) {
            return null;
        }
        int flags = u32(bytes, 0x14);
        int position = HEADER_SIZE;

        if ((flags & HAS_TARGET_ID_LIST) != 0) {
            if (position + 2 > bytes.length) {
                return null;
            }
            position += 2 + u16(bytes, position);
        }

        List<String> targets = new ArrayList<>();
        if ((flags & HAS_LINK_INFO) != 0) {
            if (position + 0x1C > bytes.length) {
                return null;
            }
            int linkInfo = position;
            int infoSize = u32(bytes, linkInfo);
            int headerSize = u32(bytes, linkInfo + 4);
            int infoFlags = u32(bytes, linkInfo + 8);
            if (infoSize <= 0 || linkInfo + infoSize > bytes.length) {
                return null;
            }
            if ((infoFlags & VOLUME_ID_AND_LOCAL_BASE_PATH) != 0) {
                if (headerSize >= 0x24) {
                    int unicodeOffset = u32(bytes, linkInfo + 0x1C);
                    if (unicodeOffset > 0 && unicodeOffset < infoSize) {
                        add(targets, string(bytes, linkInfo + unicodeOffset,
                                linkInfo + infoSize, true));
                    }
                }
                int localOffset = u32(bytes, linkInfo + 0x10);
                if (localOffset > 0 && localOffset < infoSize) {
                    add(targets, string(bytes, linkInfo + localOffset,
                            linkInfo + infoSize, false));
                }
            }
            position = linkInfo + infoSize;
        }

        String relative = null;
        if ((flags & HAS_NAME) != 0) {
            position = skipString(bytes, position, (flags & IS_UNICODE) != 0);
        }
        if ((flags & HAS_RELATIVE_PATH) != 0) {
            int start = position;
            relative = string(bytes, start, bytes.length, (flags & IS_UNICODE) != 0);
            position = skipString(bytes, start, (flags & IS_UNICODE) != 0);
        }
        if ((flags & HAS_WORKING_DIR) != 0) {
            position = skipString(bytes, position, (flags & IS_UNICODE) != 0);
        }
        if ((flags & HAS_ARGUMENTS) != 0) {
            position = skipString(bytes, position, (flags & IS_UNICODE) != 0);
        }
        if ((flags & HAS_ICON_LOCATION) != 0) {
            position = skipString(bytes, position, (flags & IS_UNICODE) != 0);
        }

        // ExtraData: the environment-variable block holds a %VARS% target.
        while (position + 8 <= bytes.length) {
            int blockSize = u32(bytes, position);
            int signature = u32(bytes, position + 4);
            if (blockSize < 8 || position + blockSize > bytes.length) {
                break;
            }
            if (signature == ENVIRONMENT_VARIABLE_BLOCK) {
                add(targets, fixedString(bytes, position + 8, 260, false));
                add(targets, fixedString(bytes, position + 8 + 260, 520, true));
            }
            position += blockSize;
        }

        for (String target : targets) {
            Path path = useful(target);
            if (path != null) {
                return path;
            }
        }
        if (relative != null && !relative.isBlank() && shortcut.getParent() != null) {
            Path path = useful(shortcut.getParent().resolve(relative).toString());
            if (path != null) {
                return path;
            }
        }
        return null;
    }

    private static void add(List<String> targets, String value) {
        if (value != null && !value.isBlank()) {
            targets.add(value.strip());
        }
    }

    /** An existing file (or bundle) named by the link, with variables expanded. */
    private static Path useful(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            Path path = Path.of(expand(raw.strip())).toAbsolutePath().normalize();
            return Files.exists(path) ? path : null;
        } catch (RuntimeException badPath) {
            return null;
        }
    }

    /** Replaces %NAME% with the environment value when the name is known. */
    private static String expand(String value) {
        StringBuilder expanded = new StringBuilder();
        int index = 0;
        while (index < value.length()) {
            int open = value.indexOf('%', index);
            int close = open < 0 ? -1 : value.indexOf('%', open + 1);
            if (open < 0 || close < 0) {
                expanded.append(value, index, value.length());
                break;
            }
            expanded.append(value, index, open);
            String name = value.substring(open + 1, close);
            String resolved = System.getenv(name);
            expanded.append(resolved == null ? value.substring(open, close + 1) : resolved);
            index = close + 1;
        }
        return expanded.toString();
    }

    // ---------------------------------------------------------------- strings

    private static String string(byte[] bytes, int start, int end, boolean unicode) {
        if (start < 0 || start >= bytes.length || start >= end) {
            return null;
        }
        int step = unicode ? 2 : 1;
        int position = start;
        while (position + step <= Math.min(end, bytes.length)) {
            if (unicode) {
                if (bytes[position] == 0 && bytes[position + 1] == 0) {
                    break;
                }
            } else if (bytes[position] == 0) {
                break;
            }
            position += step;
        }
        int length = position - start;
        if (length <= 0) {
            return null;
        }
        return new String(bytes, start, length,
                unicode ? StandardCharsets.UTF_16LE : StandardCharsets.ISO_8859_1);
    }

    private static String fixedString(byte[] bytes, int start, int length, boolean unicode) {
        if (start < 0 || start + length > bytes.length) {
            return null;
        }
        int step = unicode ? 2 : 1;
        int end = start;
        while (end + step <= start + length) {
            if (unicode) {
                if (bytes[end] == 0 && bytes[end + 1] == 0) {
                    break;
                }
            } else if (bytes[end] == 0) {
                break;
            }
            end += step;
        }
        return end == start ? null : new String(bytes, start, end - start,
                unicode ? StandardCharsets.UTF_16LE : StandardCharsets.ISO_8859_1);
    }

    private static int skipString(byte[] bytes, int position, boolean unicode) {
        if (position + 2 > bytes.length) {
            return position;
        }
        int characters = u16(bytes, position);
        return position + 2 + characters * (unicode ? 2 : 1);
    }

    // ----------------------------------------------------------- known places

    private static List<Path> knownRoots() {
        List<Path> roots = new ArrayList<>();
        String home = System.getenv("USERPROFILE");
        String publicHome = System.getenv("PUBLIC");
        String appData = System.getenv("APPDATA");
        String programData = System.getenv("ProgramData");
        if (home != null) {
            roots.add(Path.of(home, "Desktop"));
        }
        if (publicHome != null) {
            roots.add(Path.of(publicHome, "Desktop"));
        }
        if (appData != null) {
            roots.add(Path.of(appData, "Microsoft", "Windows", "Start Menu", "Programs"));
        }
        if (programData != null) {
            roots.add(Path.of(programData, "Microsoft", "Windows", "Start Menu", "Programs"));
        }
        return roots;
    }

    private static Option<String> search(Path root, String wanted) {
        if (root == null || !Files.isDirectory(root)) {
            return Option.none();
        }
        try (Stream<Path> paths = Files.walk(root, 3)) {
            String match = paths
                    .limit(MAX_SEARCH_ENTRIES)
                    .filter(Files::isRegularFile)
                    .filter(path -> path.getFileName() != null
                            && path.getFileName().toString().equalsIgnoreCase(wanted))
                    .findFirst()
                    .map(path -> path.toAbsolutePath().normalize().toString())
                    .orElse(null);
            return Option.of(match);
        } catch (IOException | RuntimeException unreadable) {
            return Option.none();
        }
    }

    // ----------------------------------------------------------------- helpers

    private static String baseName(String raw) {
        String value = raw == null ? "" : raw.strip();
        int slash = Math.max(value.lastIndexOf('/'), value.lastIndexOf('\\'));
        return slash >= 0 ? value.substring(slash + 1) : value;
    }

    private static int u16(byte[] bytes, int offset) {
        return ByteBuffer.wrap(bytes, offset, 2).order(ByteOrder.LITTLE_ENDIAN).getShort() & 0xFFFF;
    }

    private static int u32(byte[] bytes, int offset) {
        if (offset < 0 || offset + 4 > bytes.length) {
            return -1;
        }
        return ByteBuffer.wrap(bytes, offset, 4).order(ByteOrder.LITTLE_ENDIAN).getInt();
    }
}
