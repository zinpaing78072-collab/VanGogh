import { useSyncExternalStore } from "react";
import { VIZ_MODES, type VizMode } from "./visualizer/visualizer";

/**
 * The Now playing visualizer's defaults.
 *
 * The mode chips on the stage used to be component-local state, so a relaunch
 * always returned to Spectrum with the HUD on. Persisting the pair lets the
 * Settings Song tab choose what Now playing opens with.
 */
export interface VisualizerPrefs {
  mode: VizMode;
  hud: boolean;
}

export const VISUALIZER_DEFAULTS: VisualizerPrefs = {
  mode: "spectrum",
  hud: true,
};

const STORAGE_KEY = "vangogh.visualizer";

function isMode(value: unknown): value is VizMode {
  return typeof value === "string" && VIZ_MODES.some((item) => item.id === value);
}

function stored(): VisualizerPrefs {
  if (typeof window === "undefined") return { ...VISUALIZER_DEFAULTS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...VISUALIZER_DEFAULTS };
    const parsed = JSON.parse(raw) as { mode?: unknown; hud?: unknown };
    return {
      mode: isMode(parsed.mode) ? parsed.mode : VISUALIZER_DEFAULTS.mode,
      hud: typeof parsed.hud === "boolean" ? parsed.hud : VISUALIZER_DEFAULTS.hud,
    };
  } catch {
    return { ...VISUALIZER_DEFAULTS };
  }
}

let state: VisualizerPrefs = stored();
const listeners = new Set<() => void>();

function persist(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Private mode: the choice still applies for this session.
  }
}

function publish(next: VisualizerPrefs): void {
  if (next.mode === state.mode && next.hud === state.hud) return;
  state = next;
  persist();
  listeners.forEach((listener) => listener());
}

export function subscribeVisualizer(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function visualizerPrefsSnapshot(): VisualizerPrefs {
  return state;
}

export function useVisualizerPrefs(): VisualizerPrefs {
  return useSyncExternalStore(subscribeVisualizer, visualizerPrefsSnapshot, visualizerPrefsSnapshot);
}

export function setVisualizerMode(mode: VizMode): void {
  if (!isMode(mode)) return;
  publish({ ...state, mode });
}

export function setVisualizerHud(hud: boolean): void {
  publish({ ...state, hud: Boolean(hud) });
}

export function cycleVisualizerMode(): void {
  const index = VIZ_MODES.findIndex((item) => item.id === state.mode);
  const next = VIZ_MODES[(index + 1) % VIZ_MODES.length]?.id ?? VISUALIZER_DEFAULTS.mode;
  setVisualizerMode(next);
}

/** Test seam: forget the stored visualizer defaults. */
export function resetVisualizerPrefsForTest(): void {
  state = { ...VISUALIZER_DEFAULTS };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Nothing to clear.
    }
  }
  listeners.forEach((listener) => listener());
}
