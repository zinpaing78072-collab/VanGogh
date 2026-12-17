import { beforeEach, describe, expect, it } from "vitest";
import {
  MUSIC_DEFAULTS,
  clampMusicRate,
  clampMusicVolume,
  readMusicPrefs,
  resetMusicPrefsForTest,
  writeMusicPrefs,
} from "./musicPrefs";

const KEY = "vangogh.music-player";

describe("music preferences", () => {
  beforeEach(() => resetMusicPrefsForTest());

  it("starts at eighty percent and normal speed", () => {
    expect(readMusicPrefs()).toEqual({ volume: 0.8, rate: 1 });
    expect(MUSIC_DEFAULTS).toEqual({ volume: 0.8, rate: 1 });
  });

  it("round-trips and keeps the untouched field", () => {
    writeMusicPrefs({ volume: 0.45 });
    expect(readMusicPrefs()).toEqual({ volume: 0.45, rate: 1 });
    writeMusicPrefs({ rate: 1.5 });
    expect(readMusicPrefs()).toEqual({ volume: 0.45, rate: 1.5 });
  });

  it("clamps volume to 0..1 and speed to 0.5..2", () => {
    writeMusicPrefs({ volume: 3, rate: 9 });
    expect(readMusicPrefs()).toEqual({ volume: 1, rate: 2 });
    writeMusicPrefs({ volume: -2, rate: 0 });
    expect(readMusicPrefs()).toEqual({ volume: 0, rate: 0.5 });
    expect(clampMusicVolume("loud")).toBe(MUSIC_DEFAULTS.volume);
    expect(clampMusicRate(Number.NaN)).toBe(MUSIC_DEFAULTS.rate);
  });

  it("falls back on a broken entry or a single broken field", () => {
    window.localStorage.setItem(KEY, "{not json");
    expect(readMusicPrefs()).toEqual(MUSIC_DEFAULTS);

    window.localStorage.setItem(KEY, JSON.stringify({ volume: 0.4, rate: "fast" }));
    expect(readMusicPrefs()).toEqual({ volume: 0.4, rate: 1 });
  });
});
