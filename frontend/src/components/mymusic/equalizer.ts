import { useSyncExternalStore } from "react";
import { applyEq } from "./audioGraph";

/**
 * Five-band peaking EQ over Howler's master chain.
 *
 * The graph itself lives in `audioGraph.ts`, which keeps the analyser last so
 * the visualizer keeps seeing the equalised signal. Streaming (`html5`) sounds
 * bypass the Web Audio graph in Howler, so the controls are honest but have no
 * audible effect on those formats.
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

let snapshot: EqSnapshot = { enabled: false, preset: "Flat", gains: FLAT };
const listeners = new Set<() => void>();

function publish(patch: Partial<EqSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((listener) => listener());
}

export function setEqEnabled(enabled: boolean): void {
  const next = Boolean(enabled);
  if (!applyEq(next, snapshot.gains)) {
    publish({ enabled: false });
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
  gains[bounded] = Math.max(-12, Math.min(12, Number(db) || 0));
  applyEq(snapshot.enabled, gains);
  publish({ preset: "Custom", gains });
}

export function getEq(): EqSnapshot {
  return snapshot;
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
