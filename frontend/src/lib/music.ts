import { formatTime } from "./format";

/**
 * One row of My Music.
 *
 * The shape is the seam for the Java index: a real import fills `path` and
 * `demo: false`; the v1 demo library leaves `path` empty and marks every row
 * `demo: true`. Nothing in the view may assume a file exists, because nothing
 * can be imported yet.
 */
export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  year: number;
  /** Length in whole seconds. */
  duration: number;
  /** Absolute file path; empty until the index can import real files. */
  path: string;
  /** A demo row has no audio file behind it yet. */
  demo: boolean;
}

export type TrackSortKey = "title" | "artist" | "album" | "duration";
export type SortDirection = "asc" | "desc";

export interface AlbumGroup {
  album: string;
  artist: string;
  count: number;
}

/** "4:12" for a real length, an em dash for an unknown one. */
export function formatDuration(seconds: number | null | undefined): string {
  const total = Math.round(Number(seconds) || 0);
  return total > 0 ? formatTime(total) : "—";
}

/** "3h 12m" / "42m" — a library total, where uncapped minutes read badly. */
export function formatRuntime(seconds: number | null | undefined): string {
  const minutes = Math.max(0, Math.round((Number(seconds) || 0) / 60));
  if (minutes < 60) return minutes + "m";
  return Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
}

/** Case-insensitive search across the fields the list shows. */
export function filterTracks(
  tracks: readonly Track[],
  query: string,
  album = ""
): Track[] {
  const term = query.trim().toLowerCase();
  return tracks.filter((track) => {
    if (album && track.album !== album) return false;
    if (!term) return true;
    return [track.title, track.artist, track.album, track.genre, String(track.year)].some(
      (value) => value.toLowerCase().includes(term)
    );
  });
}

/** A copy, so the caller's list keeps its order. Title breaks ties. */
export function sortTracks(
  tracks: readonly Track[],
  key: TrackSortKey,
  direction: SortDirection = "asc"
): Track[] {
  const sign = direction === "asc" ? 1 : -1;
  return [...tracks].sort((a, b) => {
    if (key === "duration") {
      return (a.duration - b.duration) * sign || a.title.localeCompare(b.title);
    }
    const left = a[key].toLowerCase();
    const right = b[key].toLowerCase();
    return left.localeCompare(right) * sign || a.title.localeCompare(b.title);
  });
}

/** The album filter's options, alphabetically, with their track counts. */
export function albumGroups(tracks: readonly Track[]): AlbumGroup[] {
  const groups = new Map<string, AlbumGroup>();
  for (const track of tracks) {
    const existing = groups.get(track.album);
    if (existing) existing.count += 1;
    else groups.set(track.album, { album: track.album, artist: track.artist, count: 1 });
  }
  return [...groups.values()].sort((a, b) => a.album.localeCompare(b.album));
}

export function totalDuration(tracks: readonly Track[]): number {
  return tracks.reduce((sum, track) => sum + Math.max(0, track.duration), 0);
}
