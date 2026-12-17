/**
 * The PDF reader's own preferences.
 *
 * The reader is part of the book detail page, so its controls are display
 * settings rather than a modal's state: the page grade, the layout and whether
 * the reading pane takes the whole column. They are read once per book detail
 * mount and persisted, so a second book opens with the reader the user
 * configured.
 */

export type ReaderPaper = "theme" | "dark" | "original";
/** `width` and `page` show one page; `strip` stacks every page in one long scroll. */
export type ReaderLayout = "width" | "page" | "strip";

export interface ReaderPrefs {
  /** Stretch the page pane to the whole column and hide the detail rail. */
  fullWidth: boolean;
  /** Which grade the canvas carries. */
  paper: ReaderPaper;
  /** Fit the page's width, fit the whole page, or scroll a strip of every page. */
  layout: ReaderLayout;
}

export const READER_DEFAULTS: ReaderPrefs = {
  fullWidth: false,
  paper: "theme",
  layout: "strip",
};

const STORAGE_KEY = "vangogh.pdf-reader";

/** The grades the reader offers: the skin's, a dark sheet, or the PDF's own colours. */
const PAPERS: readonly ReaderPaper[] = ["theme", "dark", "original"];
const LAYOUTS: readonly ReaderLayout[] = ["width", "page", "strip"];

/** Settings and an open reader share one stored pair through these listeners. */
export type ReaderPrefsListener = (prefs: ReaderPrefs) => void;
const listeners = new Set<ReaderPrefsListener>();

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/** Read the stored preferences; a broken entry keeps the defaults. */
export function readReaderPrefs(): ReaderPrefs {
  if (typeof window === "undefined") return { ...READER_DEFAULTS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...READER_DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<Record<keyof ReaderPrefs, unknown>>;
    return {
      fullWidth:
        typeof parsed.fullWidth === "boolean" ? parsed.fullWidth : READER_DEFAULTS.fullWidth,
      paper: pick(parsed.paper, PAPERS, READER_DEFAULTS.paper),
      layout: pick(parsed.layout, LAYOUTS, READER_DEFAULTS.layout),
    };
  } catch {
    return { ...READER_DEFAULTS };
  }
}

/** Persist the preferences; a blocked storage keeps them for this session. */
export function writeReaderPrefs(prefs: ReaderPrefs): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Private mode: the reader still works with these values.
    }
  }
  listeners.forEach((listener) => listener({ ...prefs }));
}

/** Let Settings and the book detail page share one reader choice. */
export function subscribeReaderPrefs(listener: ReaderPrefsListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test seam: forget the stored preferences. */
export function resetReaderPrefsForTest(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
  listeners.forEach((listener) => listener({ ...READER_DEFAULTS }));
}
