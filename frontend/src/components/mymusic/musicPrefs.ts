/**
 * The music player's launch preferences: volume and playback speed.
 *
 * The dock's sliders and the Settings Song tab both write through the
 * transport, which persists each change here. A relaunch opens the transport
 * at the stored pair instead of always starting at 80% and 1x.
 */

export const MUSIC_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

export interface MusicPrefs {
  /** 0..1; independent of mute. */
  volume: number;
  /** 0.5..2 playback rate. */
  rate: number;
}

export const MUSIC_DEFAULTS: MusicPrefs = {
  volume: 0.8,
  rate: 1,
};

const STORAGE_KEY = "vangogh.music-player";

/** Keep a stored or chosen volume inside the player's 0..1 range. */
export function clampMusicVolume(value: unknown, fallback = MUSIC_DEFAULTS.volume): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

/** Keep a stored or chosen speed inside the transport's 0.5..2 range. */
export function clampMusicRate(value: unknown, fallback = MUSIC_DEFAULTS.rate): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(2, Math.max(0.5, value));
}

/** Read the stored preferences; a broken entry keeps the defaults. */
export function readMusicPrefs(): MusicPrefs {
  if (typeof window === "undefined") return { ...MUSIC_DEFAULTS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...MUSIC_DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<Record<keyof MusicPrefs, unknown>>;
    return {
      volume: clampMusicVolume(parsed.volume),
      rate: clampMusicRate(parsed.rate),
    };
  } catch {
    return { ...MUSIC_DEFAULTS };
  }
}

/** Persist one change on top of what is stored; a blocked storage keeps it live. */
export function writeMusicPrefs(patch: Partial<MusicPrefs>): MusicPrefs {
  const current = readMusicPrefs();
  const next: MusicPrefs = {
    volume:
      patch.volume === undefined
        ? current.volume
        : clampMusicVolume(patch.volume, current.volume),
    rate: patch.rate === undefined ? current.rate : clampMusicRate(patch.rate, current.rate),
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Private mode: the transport still uses these values for this session.
    }
  }
  return next;
}

/** Test seam: forget the stored volume and speed. */
export function resetMusicPrefsForTest(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}
