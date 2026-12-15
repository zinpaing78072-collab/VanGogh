import type {
  LocalMovie,
  LocalMovieDraft,
  LocalMovieFile,
  LocalMovieState,
  MovieDetail,
} from "../bridge/types";

/**
 * My Movies' small pure helpers: the row key a catalogue film gets, the draft
 * the TMDB detail's pill sends, the labels the page paints, and the URL the
 * Video.js player fetches.
 *
 * The key is the row's identity, so it is built in one place:
 * `tmdb:<id>` for a catalogue film whose video is linked later,
 * `file:<absolute path>` for a single video, `folder:<absolute path>` for a
 * folder import. The Java side uses the same spelling, which makes every add
 * route idempotent.
 */

export function catalogueKey(id: number | string): string {
  return `tmdb:${String(id)}`;
}

export function movieFileKey(path: string): string {
  return `file:${path}`;
}

export function movieFolderKey(path: string): string {
  return `folder:${path}`;
}

/**
 * The "Add to My Movies" payload. My Movies is not My Lists: the row keeps
 * only what the local library needs, and the video or folder is linked from
 * the row's detail page later.
 */
export function draftOfMovie(detail: MovieDetail): LocalMovieDraft {
  return {
    key: catalogueKey(detail.id),
    title: String(detail.title || "").trim() || "Untitled movie",
  };
}

export const STATE_LABELS: Record<LocalMovieState, string> = {
  ready: "Ready to watch",
  unlinked: "No file yet",
  missing: "Folder missing",
  nofile: "No video found",
};

/** What the detail pane offers for a row that is not ready. */
export const STATE_HINTS: Record<LocalMovieState, string> = {
  ready: "The recorded video opens in the built-in player.",
  unlinked: "Link a video or a folder of videos to start watching.",
  missing: "The linked folder is gone. Re-link it if the film moved.",
  nofile: "The folder is there, but no playable video was found in it.",
};

/** The one-letter mark a card without a still paints. */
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
export function fileLabel(file: LocalMovieFile): string {
  const label = file.relative || file.name || baseName(file.path);
  const notes: string[] = [];
  if (file.recommended && !file.selected) notes.push("suggested");
  if (file.custom) notes.push("single file");
  return notes.length ? `${label} · ${notes.join(" · ")}` : label;
}

/** Epoch seconds → "Watched 12 Mar 2026" / "Not watched yet". */
export function watchedLabel(epoch: number): string {
  const seconds = Number(epoch) || 0;
  if (seconds <= 0) return "Not watched yet";
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return "Not watched yet";
  return (
    "Watched " +
    date.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })
  );
}

/** Epoch seconds → "12 Mar 2026" / "–" — the stat-tile form. */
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
 * Whole seconds → "1:52:10" / "12:34" / "0:00". The player writes seconds, so
 * the page never has to guess a timecode format.
 */
export function clockLabel(seconds: number): string {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const rest = value % 60;
  const tail = `${minutes}:${String(rest).padStart(2, "0")}`;
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}` : tail;
}

/**
 * "12:34 of 1:52:10" / "Not started" / "1:52:10". A duration of 0 means the
 * player never reported one, so the label does not pretend to know it.
 */
export function progressLabel(movie: LocalMovie): string {
  const duration = Math.max(0, Math.floor(Number(movie.durationSeconds) || 0));
  const position = Math.max(0, Math.floor(Number(movie.positionSeconds) || 0));
  if (position > 0) {
    return duration > 0
      ? `${clockLabel(position)} of ${clockLabel(duration)}`
      : clockLabel(position);
  }
  return duration > 0 ? clockLabel(duration) : "Not started";
}

/** A 0..1 progress value as a whole percent. */
export function percentLabel(progress: number): string {
  const value = Math.max(0, Math.min(1, Number(progress) || 0));
  return `${Math.round(value * 100)}%`;
}

/**
 * The second the player resumes at. A film watched to the end starts over,
 * because resuming on the credits is never what the user wants.
 */
export function resumeSeconds(media: {
  positionSeconds: number;
  durationSeconds: number;
}): number {
  const position = Math.max(0, Math.floor(Number(media.positionSeconds) || 0));
  const duration = Math.max(0, Math.floor(Number(media.durationSeconds) || 0));
  if (duration > 0 && position >= duration - 5) return 0;
  return position;
}

/**
 * The loopback URL for one video. `baseUrl` already carries `?token=…`, so the
 * path is one more query pair. An empty base URL means the player server did
 * not start; the caller shows the reason instead of loading a bad URL.
 */
export function videoUrl(baseUrl: string, path: string): string {
  const base = String(baseUrl || "").trim();
  if (!base || !path) return "";
  const separator = base.includes("?") ? "&" : "?";
  return `${base}${separator}path=${encodeURIComponent(path)}`;
}

/** Rows whose video is ready first, then the ones needing setup, newest first. */
export function sortMovies(rows: LocalMovie[]): LocalMovie[] {
  const order: Record<LocalMovieState, number> = { ready: 0, nofile: 1, unlinked: 2, missing: 3 };
  return [...rows].sort((left, right) => {
    const byState = (order[left.state] ?? 9) - (order[right.state] ?? 9);
    return byState !== 0 ? byState : right.addedAt - left.addedAt;
  });
}
