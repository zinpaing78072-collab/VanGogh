import { useEffect, useState } from "react";
import {
  addLocalGame,
  addLocalGameFolder,
  addLocalGameLaunchFile,
  linkLocalGameFolder,
  loadLocalGameLaunchFiles,
  loadLocalGames,
  playLocalGame,
  removeLocalGame,
  resolveLocalGameDrop,
  selectLocalGameExecutable,
  stopLocalGame,
} from "../bridge/commands";
import {
  clearMyGamesNotice,
  failMyGames,
  finishMyGames,
  noticeMyGames,
  startMyGamesLoad,
} from "../app/actions";
import { useStore } from "../app/store";
import type {
  LocalGame,
  LocalGameDraft,
  LocalGameLaunchFile,
  LocalGameLaunchReply,
  LocalGamesReply,
} from "../bridge/types";
import { messageOf } from "../lib/format";

/**
 * My Games lifecycle.
 *
 * Every command is a synchronous SQLite/shallow-disk call on the Java side, and
 * each write answers with the whole reloaded library, so there is no drain: the
 * reply replaces the rows. A failed write keeps the rows on screen and reports
 * one line, because "that folder is already in My Games" is an answer, not a
 * broken page.
 */

/** The newest write owns the store, like `useLibrary`'s sequence. */
let writeSeq = 0;

function apply(reply: LocalGamesReply, fallback: string): void {
  if (reply.status === "ok") finishMyGames(reply.games ?? []);
  else noticeMyGames(reply.error || fallback);
}

/** Read the index once per page load. */
export function useMyGames(): void {
  useEffect(() => {
    let cancelled = false;
    const seq = writeSeq;
    void (async () => {
      startMyGamesLoad();
      try {
        const reply = await loadLocalGames();
        if (cancelled || seq !== writeSeq) return;
        if (reply.status === "ok") finishMyGames(reply.games ?? []);
        else failMyGames(reply.error || "Could not load My Games.");
      } catch (error) {
        if (!cancelled && seq === writeSeq) failMyGames(messageOf(error));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
}

async function write(
  command: () => Promise<LocalGamesReply>,
  fallback: string
): Promise<boolean> {
  const seq = ++writeSeq;
  clearMyGamesNotice();
  try {
    const reply = await command();
    if (seq !== writeSeq) return reply.status === "ok";
    apply(reply, fallback);
    return reply.status === "ok";
  } catch (error) {
    if (seq === writeSeq) noticeMyGames(messageOf(error));
    return false;
  }
}

/**
 * Re-reads the index while a game is running. The running flag has to clear
 * and the playtime has to climb without a write, so the page polls this every
 * few seconds until nothing is live. A newer write owns the rows; a poll that
 * loses that race drops its reply silently, because a refresh failing is not a
 * page error.
 */
export async function refreshMyGames(): Promise<void> {
  const seq = writeSeq;
  try {
    const reply = await loadLocalGames();
    if (seq !== writeSeq) return;
    if (reply.status === "ok") finishMyGames(reply.games ?? []);
  } catch {
    // Polling is best-effort: the last painted rows stay on screen.
  }
}

/** The detail page's pill: a catalogue game starts unlinked. */
export function addGameToMyGames(draft: LocalGameDraft): Promise<boolean> {
  return write(() => addLocalGame(draft), "Could not add this game.");
}

/** A picked folder becomes one already-linked row, titled by the folder. */
export function addFolderToMyGames(path: string): Promise<boolean> {
  return write(() => addLocalGameFolder(path), "Could not add that folder.");
}

/** Link or re-link one row to a picked install folder. */
export function linkMyGameFolder(key: string, path: string): Promise<boolean> {
  return write(() => linkLocalGameFolder(key, path), "Could not link that folder.");
}

/** Drops the row; the install folder on disk is untouched. */
export function removeMyGame(key: string): Promise<boolean> {
  return write(() => removeLocalGame(key), "Could not remove this game.");
}

/**
 * The launch picker's entries: detected files plus added shortcuts. A failed
 * read is not a page failure — the detail keeps the file it already has and
 * reports one line.
 */
export async function loadGameLaunchFiles(key: string): Promise<LocalGameLaunchFile[]> {
  const seq = writeSeq;
  try {
    const reply = await loadLocalGameLaunchFiles(key);
    if (seq !== writeSeq) return reply.files ?? [];
    if (reply.status === "ok") {
      finishMyGames(reply.games ?? []);
      return reply.files ?? [];
    }
    noticeMyGames(reply.error || "Could not list this game's launch files.");
    return [];
  } catch (error) {
    noticeMyGames(messageOf(error));
    return [];
  }
}

/** A launch-file write answers with the picker and the reloaded library. */
async function writeLaunchFiles(
  command: () => Promise<LocalGameLaunchReply>,
  fallback: string
): Promise<LocalGameLaunchFile[] | null> {
  const seq = ++writeSeq;
  clearMyGamesNotice();
  try {
    const reply = await command();
    if (seq !== writeSeq) return reply.status === "ok" ? reply.files ?? [] : null;
    if (reply.status === "ok") {
      finishMyGames(reply.games ?? []);
      return reply.files ?? [];
    }
    noticeMyGames(reply.error || fallback);
    return null;
  } catch (error) {
    if (seq === writeSeq) noticeMyGames(messageOf(error));
    return null;
  }
}

/** Records a dropped or browsed launch file and makes it the selected one. */
export function addGameLaunchFile(
  key: string,
  path: string
): Promise<LocalGameLaunchFile[] | null> {
  return writeLaunchFiles(
    () => addLocalGameLaunchFile(key, path),
    "Could not add that launch file."
  );
}

/** Switches Play to another file from the picker. */
export function selectGameLaunchFile(
  key: string,
  path: string
): Promise<LocalGameLaunchFile[] | null> {
  return writeLaunchFiles(
    () => selectLocalGameExecutable(key, path),
    "Could not select that launch file."
  );
}

/**
 * A dropped file whose path the webview hides: ask the Java side to find the
 * same name inside the install folder or the usual shortcut places. A null
 * answer is not an error; the caller opens the native picker instead.
 */
export async function resolveDroppedGame(key: string, name: string): Promise<string | null> {
  try {
    const reply = await resolveLocalGameDrop(key, name);
    return reply.status === "ok" ? reply.path ?? null : null;
  } catch {
    return null;
  }
}

/**
 * Starts the game file recorded on the row. The reply is the reloaded library,
 * so the row flips to running in the same round-trip. The page sends no path,
 * an unlinked row answers with the reason, and a second press while the
 * process is alive is refused by the Java side as well.
 */
export function playMyGame(key: string): Promise<boolean> {
  return write(() => playLocalGame(key), "Could not start this game.");
}

/**
 * Stops the live launch. The reply is the reloaded library, so the row returns
 * to "Ready to play" and another game may start in the same round-trip.
 */
export function stopMyGame(key: string): Promise<boolean> {
  return write(() => stopLocalGame(key), "Could not stop this game.");
}

/**
 * Whether one catalogue game is in My Games, and the pill's add action.
 * `find` returns the stored row itself, so the reference is stable while the
 * index does not change and the external-store read does not loop.
 */
export interface MyGameEntry {
  added: boolean;
  busy: boolean;
  add: () => void;
}

export function useMyGame(key: string, build: () => LocalGameDraft): MyGameEntry {
  const added = useStore((state) => state.myGames.rows.some((row) => row.key === key));
  const [busy, setBusy] = useState(false);

  return {
    added,
    busy,
    add: () => {
      if (added || busy) return;
      setBusy(true);
      void addGameToMyGames(build()).finally(() => setBusy(false));
    },
  };
}

/** The selected row, for the detail pane. */
export function useSelectedGame(): LocalGame | null {
  return useStore(
    (state) => state.myGames.rows.find((row) => row.key === state.myGames.selectedKey) ?? null
  );
}
