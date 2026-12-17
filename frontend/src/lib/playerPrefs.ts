/**
 * The movie player's own preferences.
 *
 * The skip buttons in a film or series detail seek by a step the reader
 * chooses; a series can also roll straight into the next episode, and the
 * player opens at a loudness the reader sets once. They are page state, not row
 * state, so they never touch the library and every later film and episode opens
 * with the same player.
 */

/** The steps the seek control offers, in seconds. */
export const SEEK_STEPS = [5, 10, 30] as const;

export type SeekStep = (typeof SEEK_STEPS)[number];

export interface PlayerPrefs {
  /** Seconds an arrow-key or button skip moves. */
  seekStep: SeekStep;
  /** A series opens the next episode when the current one ends. */
  autoNext: boolean;
  /** The volume a new player starts at, 0..1. */
  volume: number;
}

export const PLAYER_DEFAULTS: PlayerPrefs = {
  seekStep: 10,
  autoNext: true,
  volume: 0.8,
};

const STORAGE_KEY = "vangogh.video-player";

/** True for one of the offered steps; everything else falls back. */
export function isSeekStep(value: unknown): value is SeekStep {
  return typeof value === "number" && (SEEK_STEPS as readonly number[]).includes(value);
}

/** Keep a stored or chosen volume inside the player's 0..1 range. */
export function clampVolume(value: unknown, fallback = PLAYER_DEFAULTS.volume): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

/** Read the stored preferences; a broken entry keeps the defaults. */
export function readPlayerPrefs(): PlayerPrefs {
  if (typeof window === "undefined") return { ...PLAYER_DEFAULTS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...PLAYER_DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<Record<keyof PlayerPrefs, unknown>>;
    return {
      seekStep: isSeekStep(parsed.seekStep) ? parsed.seekStep : PLAYER_DEFAULTS.seekStep,
      autoNext:
        typeof parsed.autoNext === "boolean" ? parsed.autoNext : PLAYER_DEFAULTS.autoNext,
      volume: clampVolume(parsed.volume),
    };
  } catch {
    return { ...PLAYER_DEFAULTS };
  }
}

export type PlayerPrefsListener = (prefs: PlayerPrefs) => void;

const listeners = new Set<PlayerPrefsListener>();

/** Persist one change on top of what is stored; a blocked storage keeps it live. */
export function writePlayerPrefs(patch: Partial<PlayerPrefs>): PlayerPrefs {
  const current = readPlayerPrefs();
  const next: PlayerPrefs = {
    seekStep: isSeekStep(patch.seekStep) ? patch.seekStep : current.seekStep,
    autoNext: typeof patch.autoNext === "boolean" ? patch.autoNext : current.autoNext,
    volume: patch.volume === undefined ? current.volume : clampVolume(patch.volume, current.volume),
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Private mode: the player still uses these values for this session.
    }
  }
  listeners.forEach((listener) => listener(next));
  return next;
}

/** Let the Settings page and an open player share one preference value. */
export function subscribePlayerPrefs(listener: PlayerPrefsListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The step alone, for callers that only need the skip size. */
export function readSeekStep(): SeekStep {
  return readPlayerPrefs().seekStep;
}

/** Change the step without clearing the episode or volume choices. */
export function writeSeekStep(step: SeekStep): void {
  if (!isSeekStep(step)) return;
  writePlayerPrefs({ seekStep: step });
}

/** Test seam: forget the stored preferences. */
export function resetPlayerPrefsForTest(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}
