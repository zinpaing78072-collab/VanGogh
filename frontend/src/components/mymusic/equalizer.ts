import { useSyncExternalStore } from "react";
import { applyEq } from "./audioGraph";

/**
 * Five-band peaking EQ over Howler's master chain.
 *
 * The graph itself lives in `audioGraph.ts`, which keeps the analyser last so
 * the visualizer keeps seeing the equalised signal. Streaming (`html5`) sounds
 * bypass the Web Audio graph in Howler, so the controls are honest but have no
 * audible effect on those formats.
 *
 * The snapshot persists to localStorage so Settings and the My Music drawer
 * open with the same preset and bands after a relaunch.
 */
export const EQ_BANDS = [60, 240, 1000, 4000, 12000] as const;

export const EQ_PRESETS: Record<string, readonly number[]> = {
  Flat: [0, 0, 0, 0, 0],
  Bass: [7, 4, 0, -1, 1],
  Vocal: [-2, 1, 5, 3, 0],
  Treble: [-1, 0, 1, 5, 6],
  LateNight: [4, 2, 0, 3, -3],
};

export interface EqSnapshot {
  enabled: boolean;
  preset: string;
  gains: readonly number[];
}

const FLAT = EQ_PRESETS.Flat as readonly number[];
const STORAGE_KEY = "vangogh.equalizer";

function clampGain(value: unknown): number {
  const parsed = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return Math.max(-12, Math.min(12, parsed));
}

function stored(): EqSnapshot {
  const fallback = (): EqSnapshot => ({ enabled: false, preset: "Flat", gains: [...FLAT] });
  if (typeof window === "undefined") return fallback();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback();
    const parsed = JSON.parse(raw) as {
      enabled?: unknown;
      preset?: unknown;
      gains?: unknown;
    };
    const preset =
      typeof parsed.preset === "string" &&
      (parsed.preset === "Custom" || Object.prototype.hasOwnProperty.call(EQ_PRESETS, parsed.preset))
        ? parsed.preset
        : "Flat";
    const gains =
      Array.isArray(parsed.gains) && parsed.gains.length === EQ_BANDS.length
        ? parsed.gains.map(clampGain)
        : [...FLAT];
    return {
      enabled: parsed.enabled === true,
      preset,
      gains,
    };
  } catch {
    // A broken or blocked storage entry keeps the defaults.
    return fallback();
  }
}

let snapshot: EqSnapshot = stored();
const listeners = new Set<() => void>();

function persist(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        enabled: snapshot.enabled,
        preset: snapshot.preset,
        gains: [...snapshot.gains],
      })
    );
  } catch {
    // Private mode: the settings still apply for this session.
  }
}

function publish(patch: Partial<EqSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  persist();
  listeners.forEach((listener) => listener());
}

export function setEqEnabled(enabled: boolean): void {
  const next = Boolean(enabled);
  if (!applyEq(next, snapshot.gains)) {
    if (snapshot.enabled) publish({ enabled: false });
    return;
  }
  publish({ enabled: next });
}

export function setEqPreset(name: string): void {
  const values = EQ_PRESETS[name];
  if (!values) return;
  applyEq(snapshot.enabled, values);
  publish({ preset: name, gains: values });
}

export function setEqBand(index: number, db: number): void {
  const gains = [...snapshot.gains];
  const bounded = Math.max(0, Math.min(EQ_BANDS.length - 1, index));
  gains[bounded] = clampGain(Number(db));
  applyEq(snapshot.enabled, gains);
  publish({ preset: "Custom", gains });
}

/** Re-apply the stored snapshot to the shared chain when playback starts. */
export function applyStoredEq(): void {
  applyEq(snapshot.enabled, snapshot.gains);
}

export function getEq(): EqSnapshot {
  return snapshot;
}

/** Test seam: forget the stored bands and switches. */
export function resetEqualizerForTest(): void {
  snapshot = { enabled: false, preset: "Flat", gains: [...FLAT] };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Nothing to clear.
    }
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useEqualizer(): EqSnapshot {
  return useSyncExternalStore(subscribe, getEq, getEq);
}
