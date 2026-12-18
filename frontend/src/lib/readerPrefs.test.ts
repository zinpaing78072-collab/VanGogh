import { beforeEach, describe, expect, it } from "vitest";
import {
  READER_DEFAULTS,
  readReaderPrefs,
  resetReaderPrefsForTest,
  subscribeReaderPrefs,
  writeReaderPrefs,
} from "./readerPrefs";

const KEY = "vangogh.pdf-reader";

describe("reader preferences", () => {
  beforeEach(() => resetReaderPrefsForTest());

  it("starts from the defaults when nothing is stored", () => {
    expect(readReaderPrefs()).toEqual(READER_DEFAULTS);
    expect(readReaderPrefs().layout).toBe("strip");
  });

  it("returns a fresh copy so callers cannot mutate the defaults", () => {
    const first = readReaderPrefs();
    first.paper = "original";
    expect(readReaderPrefs()).toEqual(READER_DEFAULTS);
  });

  it("round-trips the chosen display settings", () => {
    writeReaderPrefs({ fullWidth: true, paper: "dark", layout: "page" });
    expect(readReaderPrefs()).toEqual({ fullWidth: true, paper: "dark", layout: "page" });
  });

  it("keeps the long strip as a layout", () => {
    writeReaderPrefs({ fullWidth: false, paper: "theme", layout: "strip" });
    expect(readReaderPrefs().layout).toBe("strip");
  });

  it("retires the old light grade back to the theme grade", () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({ fullWidth: false, paper: "light", layout: "strip" })
    );
    expect(readReaderPrefs().paper).toBe("theme");
  });

  it("keeps the defaults when the stored entry is not JSON", () => {
    window.localStorage.setItem(KEY, "{not json");
    expect(readReaderPrefs()).toEqual(READER_DEFAULTS);
  });

  it("rejects unknown papers and layouts, keeping the rest", () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({ fullWidth: true, paper: "sepia", layout: "spread" })
    );
    expect(readReaderPrefs()).toEqual({
      fullWidth: true,
      paper: READER_DEFAULTS.paper,
      layout: READER_DEFAULTS.layout,
    });
  });

  it("ignores a non-boolean width", () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({ fullWidth: "yes", paper: "original", layout: "page" })
    );
    expect(readReaderPrefs()).toEqual({
      fullWidth: false,
      paper: "original",
      layout: "page",
    });
  });

  it("notifies subscribers with the written prefs", () => {
    const heard: unknown[] = [];
    const unsubscribe = subscribeReaderPrefs((prefs) => heard.push(prefs));
    writeReaderPrefs({ fullWidth: true, paper: "dark", layout: "page" });
    unsubscribe();
    writeReaderPrefs({ fullWidth: false, paper: "theme", layout: "strip" });
    expect(heard).toEqual([{ fullWidth: true, paper: "dark", layout: "page" }]);
  });
});
