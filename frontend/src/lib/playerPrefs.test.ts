import { beforeEach, describe, expect, it } from "vitest";
import {
  PLAYER_DEFAULTS,
  clampVolume,
  isSeekStep,
  readPlayerPrefs,
  readSeekStep,
  resetPlayerPrefsForTest,
  writePlayerPrefs,
  writeSeekStep,
} from "./playerPrefs";

const KEY = "vangogh.video-player";

describe("player preferences", () => {
  beforeEach(() => resetPlayerPrefsForTest());

  it("starts at ten seconds, auto-next on and eighty percent volume", () => {
    expect(readSeekStep()).toBe(PLAYER_DEFAULTS.seekStep);
    expect(readSeekStep()).toBe(10);
    expect(readPlayerPrefs()).toEqual({
      seekStep: 10,
      autoNext: true,
      volume: 0.8,
    });
  });

  it("round-trips the chosen seek step", () => {
    writeSeekStep(30);
    expect(readSeekStep()).toBe(30);
  });

  it("keeps the other choices when only the step changes", () => {
    writePlayerPrefs({ autoNext: false, volume: 0.35 });
    writeSeekStep(5);
    expect(readPlayerPrefs()).toEqual({ seekStep: 5, autoNext: false, volume: 0.35 });
  });

  it("round-trips auto-next and the default volume", () => {
    writePlayerPrefs({ autoNext: false, volume: 0.25 });
    expect(readPlayerPrefs()).toEqual({ seekStep: 10, autoNext: false, volume: 0.25 });
  });

  it("clamps the volume into the player's range", () => {
    writePlayerPrefs({ volume: 2 });
    expect(readPlayerPrefs().volume).toBe(1);
    writePlayerPrefs({ volume: -1 });
    expect(readPlayerPrefs().volume).toBe(0);
    expect(clampVolume("half")).toBe(PLAYER_DEFAULTS.volume);
    expect(clampVolume(Number.NaN)).toBe(PLAYER_DEFAULTS.volume);
  });

  it("falls back when the stored entry is not JSON", () => {
    window.localStorage.setItem(KEY, "{not json");
    expect(readPlayerPrefs()).toEqual(PLAYER_DEFAULTS);
  });

  it("falls back on a step the buttons do not offer", () => {
    window.localStorage.setItem(KEY, JSON.stringify({ seekStep: 7 }));
    expect(readSeekStep()).toBe(PLAYER_DEFAULTS.seekStep);
    expect(isSeekStep(7)).toBe(false);
    expect(isSeekStep("10")).toBe(false);
    expect(isSeekStep(5)).toBe(true);
  });

  it("keeps a valid field when its neighbour is broken", () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({ seekStep: 30, autoNext: "yes", volume: 0.4 })
    );
    expect(readPlayerPrefs()).toEqual({ seekStep: 30, autoNext: true, volume: 0.4 });
  });
});
