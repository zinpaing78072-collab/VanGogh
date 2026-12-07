package vangogh.controller;

import build.krema.core.KremaCommand;
import vangogh.error.FetchError;
import vangogh.theme.BackdropConfig;
import vangogh.theme.ThemeConfig;

import java.nio.file.Path;
import java.util.List;

/**
 * The Appearance card's backend: report the stored theme (plus the theme list the
 * page renders chips from), write a new one, and save the header control's
 * per-theme backdrop tuning.
 *
 * <p>Synchronous and tiny (one small file each), so it runs on the UI thread like
 * every other command that must reply to the page — the Windows Krema constraint
 * (engine.eval is dropped off the UI thread) rules out a kickoff/drain dance
 * here, and file IO needs none of it.
 *
 * <p>{@code themes} travels with every reply so the page never carries its own
 * copy of the registry: adding a theme is one row in {@link ThemeConfig#KNOWN}
 * and one CSS file. {@code backdrops} likewise carries every theme's tuning, so
 * the page never invents a default.
 */
public class ThemeController {

    private final Path file;
    private final Path backdropFile;

    public ThemeController() {
        this(ThemeConfig.CONFIG_PATH, BackdropConfig.CONFIG_PATH);
    }

    /** Test seam: point at temp files instead of {@code ~/.van-gogh/*.conf}. */
    ThemeController(Path file) {
        this(file, file.resolveSibling("backdrop.conf"));
    }

    ThemeController(Path file, Path backdropFile) {
        this.file = file;
        this.backdropFile = backdropFile;
    }

    /** What the page paints. {@code theme} is always a known id. */
    public record ThemeReply(
            String status, String error,
            String theme, List<ThemeConfig.Choice> themes,
            List<BackdropConfig.Entry> backdrops) {}

    @KremaCommand
    public ThemeReply loadTheme() {
        return ok(ThemeConfig.read(file));
    }

    /** Saves one id. An unknown id is a caller bug the page shows as an error. */
    @KremaCommand
    public ThemeReply saveTheme(String theme) {
        return ThemeConfig.of(theme).save(file).fold(this::failed, this::ok);
    }

    /** Saves one theme's brightness and blur; values are clamped by the store. */
    @KremaCommand
    public ThemeReply saveBackdrop(String theme, double brightness, double blur) {
        if (theme == null || !ThemeConfig.isKnown(theme)) {
            return failed(new FetchError.BadInput("theme", "unknown theme: " + theme));
        }
        return BackdropConfig.read(backdropFile)
                .with(theme, brightness, blur)
                .save(backdropFile)
                .fold(this::failed, ignored -> ok(ThemeConfig.read(file)));
    }

    private ThemeReply ok(ThemeConfig config) {
        return new ThemeReply("ok", null, config.id(), ThemeConfig.known(),
                BackdropConfig.read(backdropFile).entries());
    }

    private ThemeReply failed(FetchError error) {
        return new ThemeReply("error", FetchError.uiMessage(error),
                ThemeConfig.read(file).id(), ThemeConfig.known(),
                BackdropConfig.read(backdropFile).entries());
    }
}
