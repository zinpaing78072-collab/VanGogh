import type {
  BookDetail,
  LocalBook,
  LocalBookDraft,
  LocalBookFile,
  LocalBookState,
} from "../bridge/types";

/**
 * My Books' small pure helpers: the row key a catalogue book gets, the draft
 * the detail page's pill sends, the labels the page paints, and the URL the
 * PDF.js reader fetches.
 *
 * The key is the row's identity, so it is built in one place:
 * `openlibrary:<workKey>` for a catalogue book, `file:<absolute path>` for a
 * single PDF, `folder:<absolute path>` for a folder import. The Java side uses
 * the same spelling, which makes every add route idempotent.
 */

export function bookKey(workKey: string): string {
  return `openlibrary:${String(workKey)}`;
}

export function fileKey(path: string): string {
  return `file:${path}`;
}

export function folderKey(path: string): string {
  return `folder:${path}`;
}

/**
 * The "Add to My Books" payload. My Books is not My Lists: the row keeps only
 * what the reader pane needs, and the artwork URL is the catalogue's, not a
 * cached data URI.
 */
export function draftOfBook(detail: BookDetail): LocalBookDraft {
  return {
    key: bookKey(detail.workKey),
    title: String(detail.title || "").trim() || "Untitled book",
    author: String(detail.author?.name || "").trim(),
    year: Number(detail.year) || 0,
    coverUrl: String(detail.coverUrl || "").trim(),
  };
}

export const STATE_LABELS: Record<LocalBookState, string> = {
  ready: "Ready to read",
  unlinked: "No file yet",
  missing: "Folder missing",
  nofile: "No PDF found",
};

/** What the detail pane offers for a row that is not ready. */
export const STATE_HINTS: Record<LocalBookState, string> = {
  ready: "The recorded PDF opens in the built-in reader.",
  unlinked: "Link a PDF or a folder of PDFs to start reading.",
  missing: "The linked folder is gone. Re-link it if the book moved.",
  nofile: "The folder is there, but no readable PDF was found in it.",
};

/** The one-letter mark a cover-less row paints. */
export function monogram(title: string): string {
  const letter = title.trim().charAt(0);
  return letter ? letter.toUpperCase() : "?";
}

/** The last path segment, for a folder or file label. */
export function baseName(path: string | null): string {
  const value = String(path || "").replace(/[\\/]+$/, "");
  const at = Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\"));
  return at >= 0 ? value.slice(at + 1) : value;
}

/** One picker line: the relative path, with its role appended. */
export function fileLabel(file: LocalBookFile): string {
  const label = file.relative || file.name || baseName(file.path);
  const notes: string[] = [];
  if (file.recommended && !file.selected) notes.push("suggested");
  if (file.custom) notes.push("single file");
  return notes.length ? `${label} · ${notes.join(" · ")}` : label;
}

/** Epoch seconds → "Read 12 Mar 2026" / "Not read yet". */
export function readLabel(epoch: number): string {
  const seconds = Number(epoch) || 0;
  if (seconds <= 0) return "Not read yet";
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return "Not read yet";
  return (
    "Read " +
    date.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })
  );
}

/** Epoch seconds → "Mar 12, 2026" / "–" — the stat-tile form. */
export function dateLabel(epoch: number): string {
  const seconds = Number(epoch) || 0;
  if (seconds <= 0) return "–";
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return "–";
  return date.toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** "Page 42 of 320" / "Not started" / "320 pages". */
export function progressLabel(book: LocalBook): string {
  const pageCount = Math.max(0, Math.floor(Number(book.pageCount) || 0));
  const lastPage = Math.max(0, Math.floor(Number(book.lastPage) || 0));
  if (lastPage > 0) {
    return pageCount > 0 ? `Page ${lastPage} of ${pageCount}` : `Page ${lastPage}`;
  }
  return pageCount > 0 ? `${pageCount} pages` : "Not started";
}

/** A 0..1 progress value as a whole percent. */
export function percentLabel(progress: number): string {
  const value = Math.max(0, Math.min(1, Number(progress) || 0));
  return `${Math.round(value * 100)}%`;
}

/** The page the reader resumes at: the stored page inside the current count. */
export function resumePage(book: LocalBook): number {
  const pageCount = Math.max(0, Math.floor(Number(book.pageCount) || 0));
  const lastPage = Math.max(1, Math.floor(Number(book.lastPage) || 1));
  return pageCount > 0 ? Math.min(lastPage, pageCount) : lastPage;
}

/**
 * The loopback URL for one PDF. `baseUrl` already carries `?token=…`, so the
 * path is one more query pair. An empty base URL means the reader server did
 * not start; the caller shows the reason instead of loading a bad URL.
 */
export function readerUrl(baseUrl: string, path: string): string {
  const base = String(baseUrl || "").trim();
  if (!base || !path) return "";
  const separator = base.includes("?") ? "&" : "?";
  return `${base}${separator}path=${encodeURIComponent(path)}`;
}

/** Rows whose PDF is ready first, then the ones needing setup, newest first. */
export function sortBooks(rows: LocalBook[]): LocalBook[] {
  const order: Record<LocalBookState, number> = { ready: 0, nofile: 1, unlinked: 2, missing: 3 };
  return [...rows].sort((left, right) => {
    const byState = (order[left.state] ?? 9) - (order[right.state] ?? 9);
    return byState !== 0 ? byState : right.addedAt - left.addedAt;
  });
}
