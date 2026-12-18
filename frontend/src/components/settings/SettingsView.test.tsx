import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetStore } from "../../app/store";
import { resetPlayerPrefsForTest } from "../../lib/playerPrefs";
import { resetReaderPrefsForTest } from "../../lib/readerPrefs";
import { resetTheme } from "../../theme/theme";
import { resetEqualizerForTest } from "../mymusic/equalizer";
import { resetMiniPlayerForTest } from "../mymusic/miniPlayer";
import { MUSIC_DEFAULTS, resetMusicPrefsForTest } from "../mymusic/musicPrefs";
import { myMusicPlayer } from "../mymusic/transport";
import { resetVisualizerPrefsForTest } from "../mymusic/visualizerPrefs";
import { SettingsView } from "./SettingsView";
import { resetHiatusForTest } from "../../app/hiatus";

vi.mock("../../bridge/bridge", () => ({
  invoke: vi.fn(async () => ({ status: "ok" })),
  on: vi.fn(),
  bridgeReady: () => true,
}));

vi.mock("../mymusic/audioGraph", () => ({
  applyEq: vi.fn(() => true),
  tapMediaElement: vi.fn(() => null),
}));

beforeEach(() => {
  resetStore();
  resetHiatusForTest();
  resetPlayerPrefsForTest();
  resetReaderPrefsForTest();
  resetTheme();
  resetEqualizerForTest();
  resetVisualizerPrefsForTest();
  resetMiniPlayerForTest();
  myMusicPlayer.setVolume(MUSIC_DEFAULTS.volume);
  myMusicPlayer.setRate(MUSIC_DEFAULTS.rate);
  resetMusicPrefsForTest();
});

afterEach(cleanup);

function panel(container: HTMLElement, name: string): HTMLElement {
  const element = container.querySelector<HTMLElement>(`#settingsPanel-${name}`);
  if (!element) throw new Error(`missing panel ${name}`);
  return element;
}

describe("SettingsView tabs", () => {
  it("opens on General and keeps the other panels mounted but hidden", () => {
    const { container } = render(<SettingsView hidden={false} />);

    expect(screen.getByRole("tab", { name: "General" }).getAttribute("aria-selected")).toBe(
      "true"
    );
    expect(panel(container, "general").hidden).toBe(false);
    expect(panel(container, "movie").hidden).toBe(true);
    expect(panel(container, "song").hidden).toBe(true);
    expect(panel(container, "book").hidden).toBe(true);
    expect(panel(container, "game").hidden).toBe(true);
    // Hidden panels stay in the DOM so the harness can address their controls.
    expect(container.querySelector("#movieAutoNext")).not.toBeNull();
    expect(container.querySelector("#settingEqEnabled")).not.toBeNull();
    expect(container.querySelector("#readerFullWidth")).not.toBeNull();
    expect(container.querySelector("#hiatusEnabled")).not.toBeNull();
  });

  it("switches tabs by click and arrow keys", () => {
    const { container } = render(<SettingsView hidden={false} />);

    fireEvent.click(screen.getByRole("tab", { name: "Movie" }));
    expect(screen.getByRole("tab", { name: "Movie" }).getAttribute("aria-selected")).toBe(
      "true"
    );
    expect(panel(container, "movie").hidden).toBe(false);
    expect(panel(container, "general").hidden).toBe(true);

    fireEvent.keyDown(screen.getByRole("tab", { name: "Movie" }), { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Song" }).getAttribute("aria-selected")).toBe("true");
    expect(panel(container, "song").hidden).toBe(false);

    fireEvent.keyDown(screen.getByRole("tab", { name: "Song" }), { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Book" }).getAttribute("aria-selected")).toBe(
      "true"
    );
    expect(panel(container, "book").hidden).toBe(false);

    fireEvent.keyDown(screen.getByRole("tab", { name: "Book" }), { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Game" }).getAttribute("aria-selected")).toBe(
      "true"
    );
    expect(panel(container, "game").hidden).toBe(false);

    fireEvent.keyDown(screen.getByRole("tab", { name: "Game" }), { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "General" }).getAttribute("aria-selected")).toBe(
      "true"
    );

    fireEvent.keyDown(screen.getByRole("tab", { name: "General" }), { key: "End" });
    expect(screen.getByRole("tab", { name: "Game" }).getAttribute("aria-selected")).toBe(
      "true"
    );

    fireEvent.keyDown(screen.getByRole("tab", { name: "Game" }), { key: "Home" });
    expect(screen.getByRole("tab", { name: "General" }).getAttribute("aria-selected")).toBe(
      "true"
    );
  });

  it("writes the Movie tab's controls to the shared player preferences", () => {
    const { container } = render(<SettingsView hidden={false} />);
    fireEvent.click(screen.getByRole("tab", { name: "Movie" }));

    const step = container.querySelector<HTMLButtonElement>(
      '#movieSeekStepChips [data-seek-step="30"]'
    );
    if (!step) throw new Error("missing 30 second step");
    fireEvent.click(step);
    expect(step.getAttribute("aria-pressed")).toBe("true");

    const autoNext = container.querySelector<HTMLInputElement>("#movieAutoNext");
    if (!autoNext) throw new Error("missing auto-next");
    fireEvent.click(autoNext);
    expect(autoNext.checked).toBe(false);

    const volume = container.querySelector<HTMLInputElement>("#movieDefaultVolume");
    if (!volume) throw new Error("missing default volume");
    fireEvent.change(volume, { target: { value: "50" } });
    expect(container.querySelector("#movieDefaultVolumeValue")?.textContent?.trim()).toBe("50%");

    expect(JSON.parse(window.localStorage.getItem("vangogh.video-player") ?? "{}")).toEqual({
      seekStep: 30,
      autoNext: false,
      volume: 0.5,
    });
  });

  it("keeps equalizer, visualizer and library controls on the Song tab", () => {
    const { container } = render(<SettingsView hidden={false} />);
    fireEvent.click(screen.getByRole("tab", { name: "Song" }));

    expect(container.querySelector("#playbackCard")).not.toBeNull();
    expect(container.querySelector("#equalizerCard")).not.toBeNull();
    expect(container.querySelector("#visualizerCard")).not.toBeNull();
    expect(container.querySelector("#musicLibraryCard")).not.toBeNull();
    expect(container.querySelector("#musicPlaybackCard")).not.toBeNull();

    const bass = container.querySelector<HTMLButtonElement>(
      '#eqPresetChips [data-eq-preset="Bass"]'
    );
    if (!bass) throw new Error("missing Bass preset");
    fireEvent.click(bass);
    expect(bass.getAttribute("aria-pressed")).toBe("true");
    expect(JSON.parse(window.localStorage.getItem("vangogh.equalizer") ?? "{}")).toMatchObject({
      preset: "Bass",
    });

    const waveform = container.querySelector<HTMLButtonElement>(
      '#visualizerModeChips [data-viz-mode="waveform"]'
    );
    if (!waveform) throw new Error("missing waveform mode");
    fireEvent.click(waveform);
    expect(waveform.getAttribute("aria-pressed")).toBe("true");

    const hud = container.querySelector<HTMLInputElement>("#visualizerHud");
    if (!hud) throw new Error("missing visualizer HUD switch");
    fireEvent.click(hud);
    expect(hud.checked).toBe(false);
    expect(JSON.parse(window.localStorage.getItem("vangogh.visualizer") ?? "{}")).toEqual({
      mode: "waveform",
      hud: false,
    });
  });

  it("tunes the shared backdrop from General and the reader defaults from Book", () => {
    const { container } = render(<SettingsView hidden={false} />);

    expect(container.querySelector("#backgroundCard")).not.toBeNull();
    expect(panel(container, "general").querySelector("#readingCard")).toBeNull();
    expect(panel(container, "general").querySelector("#hiatusCard")).toBeNull();
    expect(panel(container, "book").querySelector("#readingCard")).not.toBeNull();
    expect(panel(container, "game").querySelector("#hiatusCard")).not.toBeNull();

    const brightness = container.querySelector<HTMLInputElement>(
      "#settingsBackdropBrightness"
    );
    if (!brightness) throw new Error("missing backdrop brightness");
    fireEvent.change(brightness, { target: { value: "120" } });
    expect(
      container.querySelector("#settingsBackdropBrightnessValue")?.textContent?.trim()
    ).toBe("120%");
    expect(document.documentElement.style.getPropertyValue("--backdrop-brightness")).toBe(
      "1.2"
    );

    const blur = container.querySelector<HTMLInputElement>("#settingsBackdropBlur");
    if (!blur) throw new Error("missing backdrop blur");
    fireEvent.change(blur, { target: { value: "4" } });
    expect(container.querySelector("#settingsBackdropBlurValue")?.textContent?.trim()).toBe(
      "4px"
    );
    expect(document.documentElement.style.getPropertyValue("--backdrop-blur")).toBe("4px");

    fireEvent.click(screen.getByRole("tab", { name: "Book" }));

    const page = container.querySelector<HTMLButtonElement>(
      '#readerLayoutChips [data-reader-layout="page"]'
    );
    if (!page) throw new Error("missing fit page chip");
    fireEvent.click(page);
    expect(page.getAttribute("aria-pressed")).toBe("true");

    const dark = container.querySelector<HTMLButtonElement>(
      '#readerPaperChips [data-reader-paper="dark"]'
    );
    if (!dark) throw new Error("missing dark paper chip");
    fireEvent.click(dark);
    expect(dark.getAttribute("aria-pressed")).toBe("true");

    const wide = container.querySelector<HTMLInputElement>("#readerFullWidth");
    if (!wide) throw new Error("missing widen switch");
    fireEvent.click(wide);
    expect(wide.checked).toBe(true);

    expect(JSON.parse(window.localStorage.getItem("vangogh.pdf-reader") ?? "{}")).toEqual({
      fullWidth: true,
      paper: "dark",
      layout: "page",
    });
  });

  it("keeps the Game hiatus switches on the Game tab", () => {
    const { container } = render(<SettingsView hidden={false} />);
    fireEvent.click(screen.getByRole("tab", { name: "Game" }));

    expect(panel(container, "game").hidden).toBe(false);
    const keep = container.querySelector<HTMLInputElement>("#hiatusKeepMusic");
    if (!keep) throw new Error("missing hiatus keep-music switch");
    expect(keep.checked).toBe(false);
    fireEvent.click(keep);
    expect(keep.checked).toBe(true);
    expect(JSON.parse(window.localStorage.getItem("vangogh.hiatus") ?? "{}")).toEqual({
      enabled: true,
      keepMusic: true,
    });
  });

  it("writes the Song tab's music defaults through the shared transport", () => {
    const { container } = render(<SettingsView hidden={false} />);
    fireEvent.click(screen.getByRole("tab", { name: "Song" }));

    const volume = container.querySelector<HTMLInputElement>("#musicDefaultVolume");
    if (!volume) throw new Error("missing music volume");
    fireEvent.change(volume, { target: { value: "45" } });
    expect(container.querySelector("#musicDefaultVolumeValue")?.textContent?.trim()).toBe(
      "45%"
    );
    expect(myMusicPlayer.snapshot().volume).toBe(0.45);

    const fast = container.querySelector<HTMLButtonElement>(
      '#musicRateChips [data-music-rate="1.5"]'
    );
    if (!fast) throw new Error("missing 1.5x speed");
    fireEvent.click(fast);
    expect(fast.getAttribute("aria-pressed")).toBe("true");
    expect(myMusicPlayer.snapshot().rate).toBe(1.5);

    expect(JSON.parse(window.localStorage.getItem("vangogh.music-player") ?? "{}")).toEqual({
      volume: 0.45,
      rate: 1.5,
    });
  });
});
