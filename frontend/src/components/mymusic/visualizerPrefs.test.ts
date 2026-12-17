import { beforeEach, describe, expect, it } from "vitest";
import {
  VISUALIZER_DEFAULTS,
  cycleVisualizerMode,
  resetVisualizerPrefsForTest,
  setVisualizerHud,
  setVisualizerMode,
  visualizerPrefsSnapshot,
} from "./visualizerPrefs";

const KEY = "vangogh.visualizer";

beforeEach(() => resetVisualizerPrefsForTest());

describe("visualizer preferences", () => {
  it("starts on spectrum with the HUD on", () => {
    expect(visualizerPrefsSnapshot()).toEqual(VISUALIZER_DEFAULTS);
    expect(visualizerPrefsSnapshot()).toEqual({ mode: "spectrum", hud: true });
  });

  it("persists the chosen mode and HUD switch", () => {
    setVisualizerMode("waveform");
    setVisualizerHud(false);

    expect(visualizerPrefsSnapshot()).toEqual({ mode: "waveform", hud: false });
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as {
      mode?: string;
      hud?: boolean;
    };
    expect(stored).toEqual({ mode: "waveform", hud: false });
  });

  it("cycles through the known modes and wraps", () => {
    setVisualizerMode("spectrum");
    cycleVisualizerMode();
    expect(visualizerPrefsSnapshot().mode).toBe("circular");
    cycleVisualizerMode();
    expect(visualizerPrefsSnapshot().mode).toBe("waveform");
  });

  it("ignores a mode the stage does not offer", () => {
    setVisualizerMode("spectrum");
    // Type-level guard: the runtime guard protects a stale stored value too.
    setVisualizerMode("bogus" as never);
    expect(visualizerPrefsSnapshot().mode).toBe("spectrum");
  });

  it("resets both storage and snapshot for tests", () => {
    setVisualizerMode("particle");
    resetVisualizerPrefsForTest();

    expect(visualizerPrefsSnapshot()).toEqual(VISUALIZER_DEFAULTS);
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });
});
