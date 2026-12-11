import { useSyncExternalStore } from "react";
import { useStore } from "./store";
import type { LocalGame } from "./types";

/**
 * Hiatus mode: while a game launched from My Games is alive, Van Gogh steps
 * out of the way.
 *
 * A running game owns the machine, so the app stops painting: the shell, the
 * blurred backdrop and the floating player are hidden and one flat panel takes
 * their place (see `components/hiatus/HiatusScreen`). The 2 s My Games poll
 * stays on — it is the exit detector — and the only thing that moves is one
 * text node, rewritten once a second for the session clock.
 *
 * The two switches are preferences and persist next to the floating player's
 * (`vangogh.hiatus`). `suspendedFor` is a gesture, not a preference: "Show Van
 * Gogh" lifts hiatus for the current game only, and the slot is cleared when
 * that game stops or another one starts.
 *
 * `manual` is the sidebar moon button: it parks the app with no game running,
 * so the panel shows a single Stop hiatus control. Like `suspendedFor` it is a
 * gesture: it is never stored, and any explicit "show the app" gesture clears
 * it.
 */
export interface HiatusPrefs {
  /** Hide the app while a game is running. On by default. */
  enabled: boolean;
  /** Leave the music transport alone during hiatus. Off by default. */
  keepMusic: boolean;
}

export interface HiatusState extends HiatusPrefs {
  /** The game key "Show Van Gogh" lifted hiatus for; null keeps it armed. */
  suspendedFor: string | null;
  /** The sidebar's moon button parked the app with no game running. */
  manual: boolean;
}

const STORAGE_KEY = "vangogh.hiatus";

const DEFAULTS: HiatusPrefs = {
  enabled: true,
  keepMusic: false,
};

function stored(): HiatusPrefs {
  if (typeof window === "undefined") return { ...DEFAULTS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<Record<keyof HiatusPrefs, unknown>>;
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : DEFAULTS.enabled,
      keepMusic: typeof parsed.keepMusic === "boolean" ? parsed.keepMusic : DEFAULTS.keepMusic,
    };
  } catch {
    // A broken or blocked storage entry keeps the defaults.
    return { ...DEFAULTS };
  }
}

let state: HiatusState = { ...stored(), suspendedFor: null, manual: false };
const listeners = new Set<() => void>();

function set(patch: Partial<HiatusState>): void {
  const next = { ...state, ...patch };
  if (
    next.enabled === state.enabled &&
    next.keepMusic === state.keepMusic &&
    next.suspendedFor === state.suspendedFor &&
    next.manual === state.manual
  ) {
    return;
  }
  state = next;
  listeners.forEach((listener) => listener());
}

function persist(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ enabled: state.enabled, keepMusic: state.keepMusic })
    );
  } catch {
    // Private mode: the switches still work for this session.
  }
}

export function subscribeHiatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function hiatusSnapshot(): HiatusState {
  return state;
}

export function useHiatusState(): HiatusState {
  return useSyncExternalStore(subscribeHiatus, hiatusSnapshot, hiatusSnapshot);
}

export function setHiatusEnabled(enabled: boolean): void {
  set({ enabled });
  persist();
}

export function setHiatusKeepMusic(keepMusic: boolean): void {
  set({ keepMusic });
  persist();
}

/**
 * The pure rule, so a test can pin it without a DOM: the sidebar moon parks the
 * app with no game at all; otherwise hiatus is armed by the switch, needs a
 * live game, and yields to a "Show Van Gogh" for that same game.
 */
export function hiatusActiveFor(snapshot: HiatusState, runningKey: string | null): boolean {
  if (snapshot.manual) return true;
  return snapshot.enabled && runningKey !== null && snapshot.suspendedFor !== runningKey;
}

/** Sidebar moon button: park the app now, with or without a game running. */
export function enterHiatus(): void {
  set({ manual: true });
}

/** The manual panel's Stop hiatus button: bring the app back. */
export function exitHiatus(): void {
  set({ manual: false });
}

/** "Show Van Gogh" — lift hiatus until this game stops or another starts. */
export function showVanGogh(key: string): void {
  set({ suspendedFor: key, manual: false });
}

/**
 * Called whenever the running row changes. A stop (null) or a different game
 * re-arms hiatus; the same game keeps whatever the last gesture was.
 */
export function noteRunningGame(key: string | null): void {
  if (state.suspendedFor !== null && state.suspendedFor !== key) {
    set({ suspendedFor: null });
  }
}

/** Test seam: forget the stored switches and the current suspension. */
export function resetHiatusForTest(): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Nothing to clear.
    }
  }
  state = { ...DEFAULTS, suspendedFor: null, manual: false };
  listeners.forEach((listener) => listener());
}

/** Test seam: re-read the persisted switches without a page reload. */
export function reloadHiatusForTest(): void {
  state = { ...stored(), suspendedFor: null, manual: false };
  listeners.forEach((listener) => listener());
}

/**
 * The key of the live row, as a primitive: the 2 s poll replaces the row
 * object every time, and subscribing to that object would re-render the app
 * shell while the game is trying to use the machine.
 */
export function useRunningGameKey(): string | null {
  return useStore(
    (state) => state.myGames.rows.find((row) => row.running)?.key ?? null
  );
}

/** The live row itself. HiatusScreen needs the playtime, so it takes the churn. */
export function useRunningGame(): LocalGame | null {
  return useStore(
    (state) => state.myGames.rows.find((row) => row.running) ?? null
  );
}

/** The cheaper read for components that only care whether the app is resting. */
export function useHiatusActive(): boolean {
  const prefs = useHiatusState();
  return hiatusActiveFor(prefs, useRunningGameKey());
}
