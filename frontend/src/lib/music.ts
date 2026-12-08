import { formatTime } from "./format";

/**
 * One row of My Music.
 *
 * The shape is the seam for the Java index: a real import fills `path`, `src`
 * and `demo: false`; the bundled demo library leaves both empty and marks every
 * row `demo: true`. Nothing in the view may assume a file still exists, because
 * an indexed row can outlive the file on disk.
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
  /** Absolute file path from `local_song`; empty for demo rows. */
  path: string;
  /** Playable URL (the loopback media server); empty for demo rows. */
  src?: string;
  /** A demo row has no audio file behind it yet. */
  demo: boolean;
  /** Embedded cover as a blob URL; absent when the file has no artwork. */
  cover?: string | null;
  /** The album artist tag when it differs from the track artist. */
  albumArtist?: string;
  /** The track number tag; 0 when unknown. */
  trackNo?: number;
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

/**
 * Fold a title to the form two tags can be compared on: lowercase letters and
 * digits only, single spaces. Accents and punctuation are tag noise, not name.
 */
export function normalizeTitle(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * The indexed rows whose title matches the song's title.
 *
 * My Music is keyed by file tags, so a catalogue title such as "Dreams (2004
 * Remaster)" has to meet a tag of "Dreams". Containment runs both ways — the
 * row may be longer than the title or the title may carry a suffix the tag
 * dropped — but the reverse direction only accepts a whole-word prefix, so a
 * one-word row never matches every song that happens to contain that word.
 * The same artist ranks first, then an exact title, then the shortest title, so
 * the caller gets a stable list to play or to show as a choice.
 */
export function findLocalMatches(
  tracks: readonly Track[],
  title: string,
  artist = ""
): Track[] {
  const term = normalizeTitle(title);
  if (!term) return [];
  const wantedArtist = normalizeTitle(artist);
  const rank = (track: Track): number => {
    const name = normalizeTitle(track.title);
    const exact = name === term ? 0 : 1;
    const sameArtist =
      wantedArtist !== "" && normalizeTitle(track.artist).includes(wantedArtist) ? 0 : 1;
    return sameArtist * 2 + exact;
  };
  return tracks
    .filter((track) => {
      const name = normalizeTitle(track.title);
      if (!name) return false;
      return name.includes(term) || term.startsWith(name + " ");
    })
    .sort(
      (left, right) =>
        rank(left) - rank(right) ||
        left.title.length - right.title.length ||
        left.title.localeCompare(right.title)
    );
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
