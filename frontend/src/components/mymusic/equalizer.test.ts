import { beforeEach, describe, expect, it, vi } from "vitest";

const { applyEq } = vi.hoisted(() => ({ applyEq: vi.fn(() => true) }));

vi.mock("./audioGraph", () => ({ applyEq }));

import {
  EQ_BANDS,
  EQ_PRESETS,
  applyStoredEq,
  getEq,
  resetEqualizerForTest,
  setEqBand,
  setEqEnabled,
  setEqPreset,
} from "./equalizer";

const KEY = "vangogh.equalizer";

beforeEach(() => {
  applyEq.mockReset();
  applyEq.mockReturnValue(true);
  resetEqualizerForTest();
});

describe("equalizer preferences", () => {
  it("starts flat and disabled", () => {
    expect(getEq()).toEqual({ enabled: false, preset: "Flat", gains: [0, 0, 0, 0, 0] });
  });

  it("persists the enabled switch", () => {
    setEqEnabled(true);
    expect(getEq().enabled).toBe(true);
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? "{}")).toMatchObject({
      enabled: true,
      preset: "Flat",
    });
  });

  it("keeps the switch off when Web Audio is unavailable", () => {
    applyEq.mockReturnValue(false);
    setEqEnabled(true);
    expect(getEq().enabled).toBe(false);
  });

  it("applies and persists a preset", () => {
    setEqPreset("Bass");
    expect(getEq().preset).toBe("Bass");
    expect(getEq().gains).toEqual(EQ_PRESETS.Bass);
    expect(applyEq).toHaveBeenLastCalledWith(false, EQ_PRESETS.Bass);
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? "{}")).toMatchObject({
      preset: "Bass",
      gains: [...(EQ_PRESETS.Bass ?? [])],
    });
  });

  it("moves one band, clamps it and marks the preset Custom", () => {
    setEqBand(1, 99);
    expect(getEq().gains[1]).toBe(12);
    expect(getEq().preset).toBe("Custom");

    setEqBand(EQ_BANDS.length - 1, -99);
    expect(getEq().gains[EQ_BANDS.length - 1]).toBe(-12);

    setEqBand(0, 4);
    expect(getEq().gains[0]).toBe(4);
  });

  it("re-applies the stored snapshot when playback starts", () => {
    setEqPreset("Vocal");
    setEqEnabled(true);
    applyEq.mockClear();

    applyStoredEq();
    expect(applyEq).toHaveBeenCalledWith(true, EQ_PRESETS.Vocal);
  });

  it("clears storage on reset", () => {
    setEqPreset("Treble");
    resetEqualizerForTest();
    expect(getEq()).toEqual({ enabled: false, preset: "Flat", gains: [0, 0, 0, 0, 0] });
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });
});
