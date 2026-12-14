import type {
  GameDetail,
  LocalGame,
  LocalGameDraft,
  LocalGameLaunchFile,
  LocalGameState,
} from "../bridge/types";

/**
 * My Games' small pure helpers: the row key a catalogue game gets, the draft
 * the detail page's pill sends, and the labels the page paints.
 *
 * The key is the row's identity, so it is built in one place: `thegamesdb:<id>`
 * for a catalogue game, `folder:<absolute path>` for a folder import. The Java
 * side uses the same spelling, which makes both add routes idempotent.
 */

export function gameKey(id: string | number): string {
  return `thegamesdb:${String(id)}`;
}

export function folderKey(path: string): string {
  return `folder:${path}`;
}

/**
 * The "Add to My Games" payload. My Games is not My Lists: the row keeps only
 * what the install pane needs, and the artwork URL is the catalogue's, not a
 * cached data URI.
 */
export function draftOfGame(detail: GameDetail): LocalGameDraft {
  return {
    key: gameKey(detail.id),
    title: String(detail.title || "").trim() || "Untitled game",
    year: Number(detail.year) || 0,
    genre: (detail.genres || []).slice(0, 2).join(" · "),
    coverUrl: String(detail.boxartUrl || "").trim(),
  };
}

export const STATE_LABELS: Record<LocalGameState, string> = {
  ready: "Ready to play",
  unlinked: "No folder yet",
  missing: "Folder missing",
  nofile: "No game file",
};

/** What the detail pane offers for a row that is not ready. */
export const STATE_HINTS: Record<LocalGameState, string> = {
  ready: "The game file was found inside the linked folder.",
  unlinked: "Link the folder this game is installed in to make it playable.",
  missing: "The linked folder is gone. Re-link it if the game moved.",
  nofile: "The folder is there, but no launchable file was found in it.",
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

/**
 * One picker line: the relative path inside the install folder, or the
 * parent/name for an added shortcut, with its role appended. Kept pure so the
 * label can be asserted without a DOM.
 */
export function launchLabel(file: LocalGameLaunchFile): string {
  const label = file.relative || file.name || baseName(file.path);
  const notes: string[] = [];
  if (file.recommended) notes.push("suggested");
  if (file.custom) notes.push("added");
  return notes.length ? `${label} · ${notes.join(" · ")}` : label;
}

/** Epoch seconds → "Played 12 Mar 2026" / "Not played yet". */
export function playedLabel(epoch: number): string {
  const seconds = Number(epoch) || 0;
  if (seconds <= 0) return "Not played yet";
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return "Not played yet";
  return (
    "Played " +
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

/**
 * Steam's total-playtime phrasing: hours with one decimal below ten, whole
 * hours above it, minutes below an hour, and an explicit zero.
 */
export function playtimeLabel(seconds: number): string {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  if (total <= 0) return "No playtime yet";
  if (total < 60) return "< 1 minute";
  if (total < 3600) {
    const minutes = Math.round(total / 60);
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  }
  const hours = total / 3600;
  if (hours < 1.05) return "1 hour";
  if (hours < 10) return `${hours.toFixed(1)} hours`;
  return `${Math.round(hours)} hours`;
}

/**
 * A running session's stopwatch: `m:ss`, or `h:mm:ss` past the hour. Unlike
 * `formatTime` it never rounds up, so a live clock does not tick early.
 */
export function sessionLabel(seconds: number): string {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, "0")}:${rest}`;
  return `${minutes}:${rest}`;
}

/** Rows whose install is ready first, then the ones needing setup, newest first. */
export function sortGames(rows: LocalGame[]): LocalGame[] {
  const order: Record<LocalGameState, number> = { ready: 0, nofile: 1, unlinked: 2, missing: 3 };
  return [...rows].sort((left, right) => {
    const byState = (order[left.state] ?? 9) - (order[right.state] ?? 9);
    return byState !== 0 ? byState : right.addedAt - left.addedAt;
  });
}
