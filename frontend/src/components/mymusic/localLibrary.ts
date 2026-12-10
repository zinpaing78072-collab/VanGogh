import { useEffect, useSyncExternalStore } from "react";
import { parseBuffer, selectCover } from "music-metadata";
import {
  addLocalMusicFiles,
  chooseMusicFiles,
  chooseMusicFolder,
  clearLocalMusic,
  loadLocalMusic,
  pollLocalMusicScan,
  removeLocalSong,
  requestLocalMusicScan,
  saveLocalSongTags,
} from "../../bridge/commands";
import type { LocalScanReply, LocalSong, LocalSongTag } from "../../bridge/types";
import type { Track } from "../../lib/music";
import { messageOf } from "../../lib/format";

/**
 * The local library, in the page.
 *
 * Java owns the index (`local_song`) and the loopback media server. The page
 * reads a file's tags with Borewit's music-metadata from a 2 MiB range of the
 * served file, then saves them back in one batch, so the next launch builds the
 * library from the database instead of reopening every track. Rows whose
 * `tagsReadAt` is 0 (created before the metadata columns, or a failed read) are
 * read here and filled in; embedded covers are still read from the file because
 * they are not stored in the database.
 *
 * <p>Every row is a reference to the original file. Folder scans recurse on
 * the Java side, and a drop opens the native picker because a webview drop
 * exposes bytes but never the dropped path.
 */

export type LocalMusicStatus =
  | "idle"
  | "loading"
  | "scanning"
  | "importing"
  | "reading"
  | "ready"
  | "error";

export interface LocalLibraryState {
  status: LocalMusicStatus;
  tracks: Track[];
  /** Distinct parent directories, for the Folders view. */
  folders: string[];
  baseUrl: string;
  error: string | null;
  /** A short line the add popover can show while work is in progress. */
  progress: string;
  lastScan: { folder: string; scanned: number; added: number } | null;
}

const MIME: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  m4b: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  wav: "audio/wav",
  webm: "audio/webm",
  wma: "audio/x-ms-wma",
  aiff: "audio/aiff",
  aif: "audio/aiff",
  mid: "audio/midi",
  midi: "audio/midi",
};

/** Enough for ID3v2 artwork and FLAC/Vorbis blocks without reading whole files. */
const MAX_TAG_BYTES = 2 * 1024 * 1024;
const READ_CONCURRENCY = 4;
/** Rows per one-shot tag write; keeps one IPC payload small. */
const SAVE_CHUNK = 500;
/** Cover reads run after the library is usable; disk-bound, so low. */
const COVER_CONCURRENCY = 2;

const EMPTY: LocalLibraryState = {
  status: "idle",
  tracks: [],
  folders: [],
  baseUrl: "",
  error: null,
  progress: "",
  lastScan: null,
};

let state: LocalLibraryState = EMPTY;
let started = false;
/**
 * Bumped by every hydrate and by clear. A tag or cover worker that finishes
 * after a newer load (or after Clear) checks this before writing to the cache,
 * so a slow read cannot resurrect removed rows.
 */
let runToken = 0;
const listeners = new Set<() => void>();
const trackCache = new Map<string, Track>();
const coverUrls = new Set<string>();

function publish(patch: Partial<LocalLibraryState>): void {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): LocalLibraryState {
  return state;
}

/** Starts the one launch read; safe to call from every mount. */
export function ensureLocalMusic(): void {
  if (started) return;
  started = true;
  void reload();
}

export function useLocalLibrary(): LocalLibraryState {
  useEffect(() => {
    ensureLocalMusic();
  }, []);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

// ------------------------------------------------------------------ import

/**
 * Opens the native folder picker, scans recursively on the Java side, then
 * reloads the index. Cancelling the dialog is a no-op.
 */
export async function importMusicFolder(): Promise<void> {
  let folder: string | null;
  try {
    folder = await chooseMusicFolder();
  } catch (error) {
    publish({ status: "error", error: messageOf(error), progress: "" });
    return;
  }
  if (!folder) return;
  await scanFolder(folder);
}

async function scanFolder(folder: string): Promise<void> {
  publish({ status: "scanning", error: null, progress: "Scanning " + folder + "…", lastScan: null });
  try {
    const generation = await requestLocalMusicScan(folder);
    let reply: LocalScanReply = await pollLocalMusicScan(generation);
    while (reply.status === "pending") {
      await delay(150);
      reply = await pollLocalMusicScan(generation);
    }
    if (reply.status === "error") {
      throw new Error(reply.error ?? "The folder scan failed.");
    }
    publish({
      lastScan: { folder: reply.folder, scanned: reply.scanned, added: reply.added },
      progress: "",
    });
    await reload();
  } catch (error) {
    publish({ status: "error", error: messageOf(error), progress: "" });
  }
}

/**
 * Opens the native multi-file picker and indexes the chosen originals in
 * place. Nothing is copied: the drop path lands here because a webview drop
 * exposes bytes but never the original path.
 */
export async function importMusicFiles(): Promise<void> {
  let picked: string[] | null;
  try {
    picked = await chooseMusicFiles();
  } catch (error) {
    publish({ status: "error", error: messageOf(error), progress: "" });
    return;
  }
  if (!picked || picked.length === 0) return;
  publish({
    status: "importing",
    error: null,
    progress: `Adding ${picked.length} file${picked.length === 1 ? "" : "s"}…`,
  });
  try {
    const reply = await addLocalMusicFiles(picked);
    if (reply.status !== "ok") {
      throw new Error(reply.error ?? "Could not add the files.");
    }
    publish({ progress: picked.length === 1 ? "Added 1 file" : `Added ${picked.length} files` });
    await reload();
  } catch (error) {
    publish({ status: "error", error: messageOf(error), progress: "" });
  }
}

/** True when the drop carries at least one directory entry. */
export function dropHasFolder(dataTransfer: DataTransfer): boolean {
  for (const item of Array.from(dataTransfer.items ?? [])) {
    if (item.webkitGetAsEntry?.()?.isDirectory) return true;
  }
  return false;
}

/** Removes every indexed row; the audio files themselves are untouched. */
export async function clearLocalFiles(): Promise<void> {
  try {
    await clearLocalMusic();
    clearCache();
    publish({
      status: "ready",
      tracks: [],
      folders: [],
      error: null,
      progress: "",
      lastScan: null,
    });
  } catch (error) {
    publish({ status: "error", error: messageOf(error), progress: "" });
  }
}

/** Removes one indexed path without deleting the file on disk. */
export async function removeLocalFile(uri: string): Promise<void> {
  try {
    const reply = await removeLocalSong(uri);
    if (reply.status === "error") throw new Error(reply.error ?? "Could not remove the track.");
    const cached = trackCache.get(uri);
    if (cached?.cover) {
      URL.revokeObjectURL(cached.cover);
      coverUrls.delete(cached.cover);
    }
    trackCache.delete(uri);
    await reload();
  } catch (error) {
    publish({ status: "error", error: messageOf(error), progress: "" });
  }
}

// ------------------------------------------------------------------- read

async function reload(): Promise<void> {
  try {
    const reply = await loadLocalMusic();
    if (reply.status !== "ok") {
      throw new Error(reply.error ?? "Could not load the local library.");
    }
    const rows = reply.songs ?? [];
    // Drop cache entries for rows that disappeared (clear/remove).
    const present = new Set(rows.map((row) => row.uri));
    for (const uri of [...trackCache.keys()]) {
      if (present.has(uri)) continue;
      const cached = trackCache.get(uri);
      if (cached?.cover) {
        URL.revokeObjectURL(cached.cover);
        coverUrls.delete(cached.cover);
      }
      trackCache.delete(uri);
    }
    publish({ baseUrl: reply.baseUrl, error: null });
    await hydrate(rows, reply.baseUrl);
  } catch (error) {
    publish({ status: "error", error: messageOf(error), progress: "" });
  }
}

async function hydrate(rows: LocalSong[], baseUrl: string): Promise<void> {
  const run = ++runToken;
  const missing = rows.filter((row) => !trackCache.has(row.uri));
  const unread: LocalSong[] = [];
  for (const row of missing) {
    // A row with a saved read is complete: build the track without opening
    // the file. Only pre-V3 rows and failed reads need music-metadata.
    if (row.tagsReadAt > 0) trackCache.set(row.uri, trackOf(row, baseUrl));
    else unread.push(row);
  }

  const show = (): void => {
    if (run !== runToken) return;
    const tracks = rows
      .map((row) => trackCache.get(row.uri))
      .filter((track): track is Track => track !== undefined);
    publish({ tracks, folders: foldersOf(tracks) });
  };

  if (unread.length > 0) {
    publish({ status: "reading", progress: `Reading tags 0/${unread.length}` });
    const queue = [...unread];
    const tags: LocalSongTag[] = [];
    let done = 0;
    const workers = Array.from({ length: Math.min(READ_CONCURRENCY, queue.length) }, async () => {
      for (let row = queue.shift(); row !== undefined; row = queue.shift()) {
        const read = await readTrack(row.uri, baseUrl);
        if (run !== runToken) return;
        trackCache.set(row.uri, read.track);
        if (read.tagged) tags.push(tagOf(read.track));
        done += 1;
        publish({ progress: `Reading tags ${done}/${unread.length}` });
        show();
      }
    });
    await Promise.all(workers);
    if (run !== runToken) return;
    // Best effort: a failed write leaves tags_read_at at 0, so the next launch
    // reads the file again; the session cache already has the values.
    await persistTags(tags);
  }

  show();
  publish({
    status: "ready",
    progress:
      state.progress.startsWith("Added") || state.progress.startsWith("Imported")
        ? state.progress
        : "",
  });
  void loadCovers(rows, baseUrl, run);
}

/** One batch command per {@link SAVE_CHUNK} rows, in order. */
async function persistTags(tags: LocalSongTag[]): Promise<void> {
  for (let index = 0; index < tags.length; index += SAVE_CHUNK) {
    try {
      const reply = await saveLocalSongTags(tags.slice(index, index + SAVE_CHUNK));
      if (reply.status !== "ok") return;
    } catch {
      return;
    }
  }
}

/**
 * Embedded covers are not stored in the database, so they are read from the
 * file after the library is already usable. This never touches title/album/
 * artist: those came from the row. `cover: null` means "read, no artwork", so
 * a track is not retried every reload.
 */
async function loadCovers(rows: LocalSong[], baseUrl: string, run: number): Promise<void> {
  if (!baseUrl) return;
  const queue = rows.filter((row) => trackCache.get(row.uri)?.cover === undefined);
  if (queue.length === 0) return;
  const show = (): void => {
    if (run !== runToken) return;
    const tracks = rows
      .map((row) => trackCache.get(row.uri))
      .filter((track): track is Track => track !== undefined);
    publish({ tracks });
  };
  const workers = Array.from({ length: Math.min(COVER_CONCURRENCY, queue.length) }, async () => {
    for (let row = queue.shift(); row !== undefined; row = queue.shift()) {
      if (run !== runToken) return;
      const current = trackCache.get(row.uri);
      if (current === undefined) continue;
      const read = await readTrack(row.uri, baseUrl);
      if (run !== runToken) return;
      trackCache.set(row.uri, { ...current, cover: read.track.cover ?? null });
      show();
    }
  });
  await Promise.all(workers);
}

/** A track built straight from a `local_song` row; no file access. */
function trackOf(row: LocalSong, baseUrl: string): Track {
  const title = row.title?.trim() || baseName(row.uri) || "Untitled";
  const artist = row.artist?.trim() || "Unknown artist";
  const album = row.album?.trim() || folderName(row.folder ?? "") || "Unknown album";
  return {
    id: row.uri,
    title,
    artist,
    album,
    albumArtist: row.albumArtist?.trim() || artist,
    genre: row.genre?.trim() || "Unknown",
    year: row.year > 0 ? row.year : 0,
    duration: row.durationMs > 0 ? row.durationMs / 1000 : 0,
    path: row.uri,
    src: baseUrl ? streamUrl(baseUrl, row.uri) : "",
    demo: false,
    cover: undefined,
    trackNo: row.trackNo > 0 ? row.trackNo : 0,
  };
}

/** The persisted half of a tag read; the effective fallbacks are already in. */
function tagOf(track: Track): LocalSongTag {
  return {
    uri: track.path,
    title: track.title,
    artist: track.artist,
    album: track.album,
    albumArtist: track.albumArtist ?? track.artist,
    genre: track.genre,
    year: track.year,
    durationMs: Math.round(track.duration * 1000),
    trackNo: track.trackNo ?? 0,
  };
}

interface TrackRead {
  track: Track;
  /** False when the tag block could not be parsed; the row must stay unread. */
  tagged: boolean;
}

async function readTrack(uri: string, baseUrl: string): Promise<TrackRead> {
  const fallback = fallbackTrack(uri, baseUrl);
  if (!baseUrl) return { track: fallback, tagged: false };

  try {
    const url = streamUrl(baseUrl, uri);
    const response = await fetch(url, {
      headers: { Range: `bytes=0-${MAX_TAG_BYTES - 1}` },
    });
    if (!response.ok && response.status !== 206) {
      throw new Error(`HTTP ${response.status}`);
    }
    const total =
      totalFrom(response.headers.get("content-range")) ||
      Number(response.headers.get("content-length")) ||
      0;
    const bytes = new Uint8Array(await response.arrayBuffer());
    const metadata = await parseBuffer(
      bytes,
      { mimeType: mimeOf(uri), size: total || bytes.length },
      { duration: true }
    );
    const common = metadata.common;
    const artist = common.artist ?? common.albumArtist ?? "Unknown artist";
    const duration = Number(metadata.format.duration ?? 0);
    return {
      track: {
        ...fallback,
        title: common.title ?? fallback.title,
        artist,
        album: common.album ?? fallback.album,
        albumArtist: common.albumArtist ?? artist,
        genre: common.genres?.[0] ?? fallback.genre,
        year: common.year ?? 0,
        duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
        trackNo: common.trackNumber ?? 0,
        cover: coverOf(common.picture),
      },
      tagged: true,
    };
  } catch {
    // A truncated tag block, an unsupported codec or a file that vanished
    // between scan and read: keep the row with filename metadata.
    return { track: fallback, tagged: false };
  }
}

function fallbackTrack(uri: string, baseUrl: string): Track {
  const folder = folderOf(uri);
  return {
    id: uri,
    title: baseName(uri) || "Untitled",
    artist: "Unknown artist",
    album: folderName(folder) || "Unknown album",
    albumArtist: "Unknown artist",
    genre: "Unknown",
    year: 0,
    duration: 0,
    path: uri,
    src: baseUrl ? streamUrl(baseUrl, uri) : "",
    demo: false,
    cover: null,
    trackNo: 0,
  };
}

/** The blob URL for an embedded picture, or null when the tags carry none. */
function coverOf(pictures: { format: string; data: Uint8Array }[] | undefined): string | null {
  const picture = selectCover(pictures);
  if (!picture) return null;
  const bytes = new Uint8Array(picture.data.byteLength);
  bytes.set(picture.data);
  const url = URL.createObjectURL(new Blob([bytes.buffer], { type: picture.format }));
  coverUrls.add(url);
  return url;
}

// ----------------------------------------------------------------- helpers

export function streamUrl(baseUrl: string, uri: string): string {
  return `${baseUrl}&path=${encodeURIComponent(uri)}`;
}

export function baseName(value: string): string {
  const name = value.split(/[\\/]/).pop() ?? value;
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

export function folderOf(uri: string): string {
  const index = Math.max(uri.lastIndexOf("/"), uri.lastIndexOf("\\"));
  return index > 0 ? uri.slice(0, index) : "";
}

export function folderName(folder: string): string {
  const index = Math.max(folder.lastIndexOf("/"), folder.lastIndexOf("\\"));
  return index >= 0 ? folder.slice(index + 1) : folder;
}

function mimeOf(uri: string): string {
  const dot = uri.lastIndexOf(".");
  return dot < 0 ? "" : MIME[uri.slice(dot + 1).toLowerCase()] ?? "";
}

function totalFrom(contentRange: string | null): number {
  if (!contentRange) return 0;
  const slash = contentRange.lastIndexOf("/");
  return slash < 0 ? 0 : Number(contentRange.slice(slash + 1)) || 0;
}

function foldersOf(tracks: readonly Track[]): string[] {
  const folders = new Set<string>();
  for (const track of tracks) {
    const folder = folderOf(track.path);
    if (folder) folders.add(folder);
  }
  return [...folders].sort((left, right) => left.localeCompare(right));
}

function clearCache(): void {
  runToken += 1;
  for (const url of coverUrls) URL.revokeObjectURL(url);
  coverUrls.clear();
  trackCache.clear();
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}
