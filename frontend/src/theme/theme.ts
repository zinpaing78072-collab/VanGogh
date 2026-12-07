import { useSyncExternalStore } from "react";
import { invoke } from "../bridge/bridge";
import type { ThemeBackdrop, ThemeChoice, ThemeReply } from "../bridge/types";

/**
 * Theme switching — the one place that knows a theme exists — plus the
 * per-theme backdrop tuning the header control edits.
 *
 * A theme is CSS only: move <html data-theme> and the #themeSkin href, nothing
 * else. The list is never kept here as a source of truth; `loadTheme` returns
 * it from ThemeConfig.KNOWN in Java, so a new skin is one CSS file plus one
 * Java row. Backdrop values are stored by BackdropConfig and arrive with the
 * same reply, so a theme's first paint already carries its tuning.
 */

const DEFAULT_THEME = "starry";

/** The two knobs; the ranges are the contract with BackdropConfig.Tuning. */
export const BACKDROP_BRIGHTNESS = { min: 0.5, max: 1.5, step: 0.05 } as const;
export const BACKDROP_BLUR = { min: 0, max: 16, step: 1 } as const;
export const DEFAULT_BACKDROP: BackdropTuning = { brightness: 1, blur: 0 };

export interface BackdropTuning {
  brightness: number;
  blur: number;
}

export interface ThemeState {
  theme: string;
  themes: ThemeChoice[];
  backdrops: Record<string, BackdropTuning>;
  status: string;
  tone: "" | "ok" | "error";
  saving: boolean;
}

let themeState: ThemeState = {
  theme: DEFAULT_THEME,
  themes: [],
  backdrops: {},
  status: "",
  tone: "",
  saving: false,
};

const listeners = new Set<() => void>();

function setThemeState(next: Partial<ThemeState>): void {
  themeState = { ...themeState, ...next };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTheme(): ThemeState {
  return useSyncExternalStore(
    subscribe,
    () => themeState,
    () => themeState
  );
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/** The page reads these two on the .backdrop wrapper's filter. */
function applyBackdrop(tuning: BackdropTuning): void {
  const style = document.documentElement.style;
  style.setProperty("--backdrop-brightness", String(tuning.brightness));
  style.setProperty("--backdrop-blur", tuning.blur + "px");
}

function tuningOf(theme: string): BackdropTuning {
  return themeState.backdrops[theme] ?? DEFAULT_BACKDROP;
}

function adoptBackdrops(entries: ThemeBackdrop[] | undefined): void {
  if (!Array.isArray(entries)) return;
  const backdrops: Record<string, BackdropTuning> = { ...themeState.backdrops };
  for (const entry of entries) {
    if (!entry || typeof entry.theme !== "string") continue;
    backdrops[entry.theme] = {
      brightness: clamp(
        Number(entry.brightness),
        BACKDROP_BRIGHTNESS.min,
        BACKDROP_BRIGHTNESS.max,
        DEFAULT_BACKDROP.brightness
      ),
      blur: clamp(Number(entry.blur), BACKDROP_BLUR.min, BACKDROP_BLUR.max, DEFAULT_BACKDROP.blur),
    };
  }
  setThemeState({ backdrops });
}

/** Point the page at one theme, tuning included. Safe before the reply arrives. */
export function applyTheme(id: string): void {
  if (!id) return;
  setThemeState({ theme: id });
  document.documentElement.dataset.theme = id;
  applyBackdrop(tuningOf(id));

  const skin = document.getElementById("themeSkin");
  if (skin) {
    // Compare the authored value, not the resolved URL: assigning the same
    // href again would refetch the sheet the browser already has.
    const href = "theme-" + id + ".css";
    if (skin.getAttribute("href") !== href) skin.setAttribute("href", href);
  }
}

function adopt(reply: ThemeReply | null | undefined): void {
  if (!reply || reply.status !== "ok") return;
  if (Array.isArray(reply.themes)) setThemeState({ themes: reply.themes });
  adoptBackdrops(reply.backdrops);
  applyTheme(reply.theme || DEFAULT_THEME);
}

/** Load the stored theme and the list. Never throws. */
export async function initTheme(): Promise<string> {
  try {
    adopt(await invoke("loadTheme", {}));
  } catch (error) {
    console.warn("[theme] loadTheme failed, keeping", themeState.theme, error);
  }
  return themeState.theme;
}

/** Settings opened: retry a failed startup load, then repaint. */
export async function openThemeCard(): Promise<void> {
  if (themeState.themes.length === 0) {
    await initTheme();
  }
}

export async function chooseTheme(id: string): Promise<void> {
  if (themeState.saving || id === themeState.theme) return;
  const previous = themeState.theme;
  applyTheme(id);
  setThemeState({ status: "", tone: "", saving: true });

  try {
    const reply = await invoke("saveTheme", { theme: id });
    if (!reply || reply.status === "error") {
      applyTheme(previous);
      setThemeState({
        status: (reply && reply.error) || "Could not save the theme.",
        tone: "error",
      });
      return;
    }
    adopt(reply);
    setThemeState({ status: "Theme saved.", tone: "ok" });
  } catch (error) {
    applyTheme(previous);
    setThemeState({
      status: "Could not save the theme: " + String(error),
      tone: "error",
    });
  } finally {
    setThemeState({ saving: false });
  }
}

/** Live preview while a slider moves; the save is debounced by the control. */
export function setBackdrop(theme: string, tuning: BackdropTuning): void {
  setThemeState({ backdrops: { ...themeState.backdrops, [theme]: tuning } });
  if (themeState.theme === theme) applyBackdrop(tuning);
}

/** Persist one theme's tuning. The reply is the clamped truth (all themes). */
export async function saveBackdrop(theme: string, tuning: BackdropTuning): Promise<void> {
  const reply = await invoke("saveBackdrop", {
    theme,
    brightness: tuning.brightness,
    blur: tuning.blur,
  });
  if (!reply || reply.status === "error") {
    throw new Error((reply && reply.error) || "Could not save the backdrop.");
  }
  adoptBackdrops(reply.backdrops);
}

/** Test seam. */
export function resetTheme(): void {
  themeState = {
    theme: DEFAULT_THEME,
    themes: [],
    backdrops: {},
    status: "",
    tone: "",
    saving: false,
  };
  listeners.forEach((listener) => listener());
}
