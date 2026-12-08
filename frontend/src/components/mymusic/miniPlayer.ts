import { useSyncExternalStore } from "react";

/**
 * The floating player's own slice of state.
 *
 * The transport is global but the dock is not: My Music owns the full player,
 * and every other view gets this small one. The preferences live here rather
 * than in the app store because the widget is the only consumer; the Settings
 * page and the player drawer read the same store so both stay in agreement.
 *
 * Only the position and the two switches are persisted. `dismissed` is a
 * per-track gesture: a new track brings the window back, because a hidden
 * window must never be the only way to hear what started playing.
 */
export interface MiniPlayerState {
  /** Viewport px of the top-left corner; null keeps the default corner. */
  x: number | null;
  y: number | null;
  /** Show the live spectrum instead of the cover. */
  visualizer: boolean;
  /** Closing the window pauses playback. */
  stopOnClose: boolean;
  /** Hidden for the current track only. */
  dismissed: boolean;
}

const STORAGE_KEY = "vangogh.mini-player";

const DEFAULTS: MiniPlayerState = {
  x: null,
  y: null,
  visualizer: true,
  stopOnClose: true,
  dismissed: false,
};

function stored(): MiniPlayerState {
  if (typeof window === "undefined") return { ...DEFAULTS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<Record<keyof MiniPlayerState, unknown>>;
    return {
      ...DEFAULTS,
      x: typeof parsed.x === "number" && Number.isFinite(parsed.x) ? parsed.x : null,
      y: typeof parsed.y === "number" && Number.isFinite(parsed.y) ? parsed.y : null,
      visualizer: typeof parsed.visualizer === "boolean" ? parsed.visualizer : DEFAULTS.visualizer,
      stopOnClose: typeof parsed.stopOnClose === "boolean" ? parsed.stopOnClose : DEFAULTS.stopOnClose,
    };
  } catch {
    // A broken or blocked storage entry keeps the defaults.
    return { ...DEFAULTS };
  }
}

let state: MiniPlayerState = stored();
let lastTrackId = "";
const listeners = new Set<() => void>();
let saveTimer: number | null = null;

function persist(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        x: state.x,
        y: state.y,
        visualizer: state.visualizer,
        stopOnClose: state.stopOnClose,
      })
    );
  } catch {
    // Private mode: the widget still works for this session.
  }
}

/** Position changes arrive at pointer rate; write them once the drag settles. */
function schedulePersist(): void {
  if (typeof window === "undefined") return;
  if (saveTimer !== null) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    persist();
  }, 150);
}

function set(patch: Partial<MiniPlayerState>): void {
  const next = { ...state, ...patch };
  if (
    next.x === state.x &&
    next.y === state.y &&
    next.visualizer === state.visualizer &&
    next.stopOnClose === state.stopOnClose &&
    next.dismissed === state.dismissed
  ) {
    return;
  }
  state = next;
  listeners.forEach((listener) => listener());
}

export function subscribeMiniPlayer(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function miniPlayerSnapshot(): MiniPlayerState {
  return state;
}

/** The floating player's switches, position and dismissal flag. */
export function useMiniPlayer(): MiniPlayerState {
  return useSyncExternalStore(subscribeMiniPlayer, miniPlayerSnapshot, miniPlayerSnapshot);
}

/** A new track always gets a visible window. */
export function noteMiniTrack(id: string): void {
  if (id === lastTrackId) return;
  lastTrackId = id;
  if (state.dismissed) set({ dismissed: false });
}

export function dismissMiniPlayer(): void {
  set({ dismissed: true });
}

export function showMiniPlayer(): void {
  set({ dismissed: false });
}

export function setMiniVisualizer(visualizer: boolean): void {
  set({ visualizer });
  persist();
}

export function setMiniStopOnClose(stopOnClose: boolean): void {
  set({ stopOnClose });
  persist();
}

/** Move the window; the caller has already clamped it to the viewport. */
export function moveMiniPlayer(x: number, y: number): void {
  set({ x, y });
  schedulePersist();
}

/** Back to the default bottom-right corner. */
export function resetMiniPlayerPosition(): void {
  set({ x: null, y: null });
  persist();
}

/** Test seam: forget the stored position and switches. */
export function resetMiniPlayerForTest(): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Nothing to clear.
    }
  }
  if (saveTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(saveTimer);
    saveTimer = null;
  }
  lastTrackId = "";
  state = { ...DEFAULTS };
  listeners.forEach((listener) => listener());
}
