import { useEffect, useState } from "react";
import {
  addLocalMovie,
  addLocalMovieEpisodes,
  addLocalMovieFile,
  addLocalMovieFolder,
  linkLocalMovie,
  loadLocalMovieEpisodes,
  loadLocalMovieFiles,
  loadLocalMovies,
  pollLocalMoviePosters,
  refreshLocalMoviePosters,
  removeLocalMovie,
  removeLocalMovieEpisode,
  reorderLocalMovieEpisodes,
  resolveLocalMovieDrop,
  saveLocalMovieEpisodeProgress,
  saveLocalMovieProgress,
  selectLocalMovieEpisode,
  selectLocalMovieFile,
  setLocalMovieKind,
} from "../bridge/commands";
import {
  clearMyMoviesNotice,
  failMyMovies,
  finishMyMovies,
  noticeMyMovies,
  setMyMovieArt,
  startMyMoviesLoad,
} from "../app/actions";
import { getState, useStore } from "../app/store";
import type {
  LocalMovie,
  LocalMovieDraft,
  LocalMovieEpisode,
  LocalMovieEpisodesReply,
  LocalMovieFile,
  LocalMovieFilesReply,
  LocalMovieKind,
  LocalMoviesReply,
} from "../bridge/types";
import { messageOf } from "../lib/format";
import { streamArt } from "../lib/artStream";

/**
 * My Movies lifecycle.
 *
 * Every command is a synchronous SQLite/bounded-disk call on the Java side,
 * and each write answers with the whole reloaded library, so there is no
 * drain: the reply replaces the rows. The reply also carries the loopback
 * player server's base URL, which the player uses to fetch the selected video.
 * A failed write keeps the rows on screen and reports one line.
 *
 * A series' episode commands answer with the library *and* the rail, so the
 * selected episode, its progress and its order all land in one round-trip.
 */

/** The newest write owns the store, like `useLibrary`'s sequence. */
let writeSeq = 0;

function apply(reply: LocalMoviesReply, fallback: string): void {
  if (reply.status === "ok") finishMyMovies(reply.movies ?? [], reply.baseUrl ?? "");
  else noticeMyMovies(reply.error || fallback);
}

/** Read the index once per page load. */
export function useMyMovies(): void {
  useEffect(() => {
    let cancelled = false;
    const seq = writeSeq;
    void (async () => {
      startMyMoviesLoad();
      try {
        const reply = await loadLocalMovies();
        if (cancelled || seq !== writeSeq) return;
        if (reply.status === "ok") {
          finishMyMovies(reply.movies ?? [], reply.baseUrl ?? "");
        } else {
          failMyMovies(reply.error || "Could not load My Movies.");
        }
      } catch (error) {
        if (!cancelled && seq === writeSeq) failMyMovies(messageOf(error));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
}

const POSTER_POLL_MS = 150;

/**
 * The shelf's poster stream. A local row is a file, not a catalogue entry, so
 * the Java side matches its title on TMDB once and caches the image in
 * {@code local_movie_poster}. The stream starts only while My Movies is
 * visible, like My Lists' artwork, so a launch never searches for a page the
 * user has not opened; the cached side answers a re-open without the network.
 */
export function useMyMoviePosters(hidden: boolean, count: number): void {
  useEffect(() => {
    if (hidden || count === 0) return;
    let cancelled = false;
    void streamArt({
      arm: refreshLocalMoviePosters,
      poll: pollLocalMoviePosters,
      stale: () => cancelled,
      pollMs: POSTER_POLL_MS,
      missing: posterMissing,
    });
    return () => {
      cancelled = true;
    };
  }, [hidden, count]);
}

/** A row still waiting for its poster: the stream's reason to retry once. */
function posterMissing(): boolean {
  const { myMovies } = getState();
  return myMovies.rows.some((row) => !myMovies.art[row.key]);
}

/** The localMoviePoster event handler: `id` is the row key. */
export function recordMyMoviePoster(key: string, dataUri: string): void {
  setMyMovieArt(key, dataUri);
}

async function write(
  command: () => Promise<LocalMoviesReply>,
  fallback: string
): Promise<boolean> {
  const seq = ++writeSeq;
  clearMyMoviesNotice();
  try {
    const reply = await command();
    if (seq !== writeSeq) return reply.status === "ok";
    apply(reply, fallback);
    return reply.status === "ok";
  } catch (error) {
    if (seq === writeSeq) noticeMyMovies(messageOf(error));
    return false;
  }
}

/**
 * A series write answers with the rail; the rows land in the store and the
 * episodes come back to the detail. A failure is a notice, never a blank page.
 */
async function writeSeries(
  command: () => Promise<LocalMovieEpisodesReply>,
  fallback: string
): Promise<LocalMovieEpisode[] | null> {
  const seq = ++writeSeq;
  clearMyMoviesNotice();
  try {
    const reply = await command();
    if (seq !== writeSeq) return reply.status === "ok" ? reply.episodes ?? [] : null;
    if (reply.status === "ok") {
      finishMyMovies(reply.movies ?? []);
      return reply.episodes ?? [];
    }
    noticeMyMovies(reply.error || fallback);
    return null;
  } catch (error) {
    if (seq === writeSeq) noticeMyMovies(messageOf(error));
    return null;
  }
}

/** A catalogue film becomes one unlinked row; a video or folder links later. */
export function addMovieToMyMovies(draft: LocalMovieDraft): Promise<boolean> {
  return write(() => addLocalMovie(draft), "Could not add this movie.");
}

/** A picked video becomes one already-linked row. */
export function addFileToMyMovies(path: string): Promise<boolean> {
  return write(() => addLocalMovieFile(path), "Could not add that video.");
}

/** A picked folder becomes one row of the chosen kind. */
export function addFolderToMyMovies(
  path: string,
  kind: LocalMovieKind = "movie"
): Promise<boolean> {
  return write(() => addLocalMovieFolder(path, kind), "Could not add that folder.");
}

/**
 * Link or re-link one row to a video or a folder of videos. A supplied kind
 * turns the folder into a series (indexing its episodes) in the same write.
 */
export function linkMyMovie(
  key: string,
  path: string,
  kind?: LocalMovieKind
): Promise<boolean> {
  return write(() => linkLocalMovie(key, path, kind), "Could not link that video.");
}

/** Drops the row; the video on disk is untouched. */
export function removeMyMovie(key: string): Promise<boolean> {
  return write(() => removeLocalMovie(key), "Could not remove this movie.");
}

/**
 * The picker's entries: every video in the row's folder, or the single file a
 * single-file row carries. A failed read is not a page failure — the detail
 * keeps the file it already has and reports one line.
 */
export async function loadMovieFiles(key: string): Promise<LocalMovieFile[]> {
  const seq = writeSeq;
  try {
    const reply = await loadLocalMovieFiles(key);
    if (seq !== writeSeq) return reply.files ?? [];
    if (reply.status === "ok") {
      finishMyMovies(reply.movies ?? []);
      return reply.files ?? [];
    }
    noticeMyMovies(reply.error || "Could not list this movie's videos.");
    return [];
  } catch (error) {
    noticeMyMovies(messageOf(error));
    return [];
  }
}

/** Switches the player to another video in the picker. */
export async function selectMovieFile(
  key: string,
  path: string
): Promise<LocalMovieFile[] | null> {
  const seq = ++writeSeq;
  clearMyMoviesNotice();
  try {
    const reply: LocalMovieFilesReply = await selectLocalMovieFile(key, path);
    if (seq !== writeSeq) return reply.status === "ok" ? reply.files ?? [] : null;
    if (reply.status === "ok") {
      finishMyMovies(reply.movies ?? []);
      return reply.files ?? [];
    }
    noticeMyMovies(reply.error || "Could not select that video.");
    return null;
  } catch (error) {
    if (seq === writeSeq) noticeMyMovies(messageOf(error));
    return null;
  }
}

/**
 * Records the position the player last showed. Called sparsely while the film
 * runs and once when the player closes; the reply reloads the library so the
 * card's progress matches without a second round-trip. A failure is a notice,
 * never a broken player.
 */
export function saveMovieProgress(
  key: string,
  position: number,
  duration: number
): Promise<boolean> {
  return write(
    () => saveLocalMovieProgress(key, position, duration),
    "Could not save watch progress."
  );
}

/** The selected row, for the detail pane. */
export function useSelectedMovie(): LocalMovie | null {
  return useStore(
    (state) => state.myMovies.rows.find((row) => row.key === state.myMovies.selectedKey) ?? null
  );
}

/**
 * Whether one catalogue film is in My Movies, and the pill's add action.
 * MyMoviesView is always mounted, so its first load has already filled the
 * rows the lookup reads; the selector returns a plain boolean, so the
 * external-store read does not loop.
 */
export interface MyMovieEntry {
  added: boolean;
  busy: boolean;
  add: () => void;
}

export function useMyMovie(key: string, build: () => LocalMovieDraft): MyMovieEntry {
  const added = useStore((state) => state.myMovies.rows.some((row) => row.key === key));
  const [busy, setBusy] = useState(false);

  return {
    added,
    busy,
    add: () => {
      if (added || busy) return;
      setBusy(true);
      void addMovieToMyMovies(build()).finally(() => setBusy(false));
    },
  };
}

// ------------------------------------------------------------------- series

/** The episode rail, in display order, for a series detail. */
export async function loadMovieEpisodes(key: string): Promise<LocalMovieEpisode[]> {
  const seq = writeSeq;
  try {
    const reply = await loadLocalMovieEpisodes(key);
    if (seq !== writeSeq) return reply.episodes ?? [];
    if (reply.status === "ok") {
      finishMyMovies(reply.movies ?? []);
      return reply.episodes ?? [];
    }
    noticeMyMovies(reply.error || "Could not list this series' episodes.");
    return [];
  } catch (error) {
    noticeMyMovies(messageOf(error));
    return [];
  }
}

/**
 * Switches a row between a film and a series. Turning a series into a film
 * keeps the chosen episode as the row's video, so the film opens right away.
 */
export function setMyMovieKind(
  key: string,
  kind: LocalMovieKind,
  path = ""
): Promise<LocalMovieEpisode[] | null> {
  return writeSeries(
    () => setLocalMovieKind(key, kind, path),
    "Could not switch this row's layout."
  );
}

/** Adds dropped or picked videos to a series and renumbers the rail. */
export function addMyMovieEpisodes(
  key: string,
  paths: string[]
): Promise<LocalMovieEpisode[] | null> {
  return writeSeries(
    () => addLocalMovieEpisodes(key, paths),
    "Could not add those episodes."
  );
}

/** Opens one episode and mirrors its stored position onto the row. */
export function selectMyMovieEpisode(
  key: string,
  path: string
): Promise<LocalMovieEpisode[] | null> {
  return writeSeries(
    () => selectLocalMovieEpisode(key, path),
    "Could not open that episode."
  );
}

/** Drops one episode from a series' rail; the file on disk is untouched. */
export function removeMyMovieEpisode(
  key: string,
  path: string
): Promise<LocalMovieEpisode[] | null> {
  return writeSeries(
    () => removeLocalMovieEpisode(key, path),
    "Could not remove that episode."
  );
}

/** Saves a dragged episode order; only the ordinals move, never a file. */
export function reorderMyMovieEpisodes(
  key: string,
  paths: string[]
): Promise<LocalMovieEpisode[] | null> {
  return writeSeries(
    () => reorderLocalMovieEpisodes(key, paths),
    "Could not save the episode order."
  );
}

/** Records an episode's position; the rail and the row both update. */
export function saveMyMovieEpisodeProgress(
  key: string,
  path: string,
  position: number,
  duration: number
): Promise<LocalMovieEpisode[] | null> {
  return writeSeries(
    () => saveLocalMovieEpisodeProgress(key, path, position, duration),
    "Could not save watch progress."
  );
}

/**
 * A dropped file whose path the webview hides: ask the Java side to find the
 * same name inside the series folder. A null answer is not an error; the
 * caller opens the native picker instead.
 */
export async function resolveDroppedMovie(key: string, name: string): Promise<string | null> {
  try {
    const reply = await resolveLocalMovieDrop(key, name);
    return reply.status === "ok" ? reply.path ?? null : null;
  } catch {
    return null;
  }
}
