import { useEffect } from "react";
import {
  deleteLibraryItem,
  loadLibrary,
  pollLibraryArt,
  refreshLibraryArt,
  saveLibraryItem,
} from "../bridge/commands";
import {
  failLibrary,
  finishLibrary,
  setLibraryArt,
  startLibraryLoad,
} from "../app/actions";
import { useStore } from "../app/store";
import type { LibraryForm, LibraryItem } from "../app/types";
import type { LibraryDraft, LibraryReply } from "../bridge/types";
import { itemKey, libraryKey, nextStatus } from "../lib/library";
import { messageOf } from "../lib/format";

/**
 * My Lists lifecycle: one library read at launch (so a detail page knows
 * whether its record is saved), a drained artwork stream, and the writes.
 *
 * Every command here is a synchronous local SQLite call on the Java side; only
 * the artwork prefetch is asynchronous, so it is polled the way the browse
 * poster streams are.
 */

const ART_POLL_MS = 150;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Read the library once per page load. */
export function useLibrary(): void {
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      startLibraryLoad();
      try {
        const reply = await loadLibrary();
        if (cancelled) return;
        if (reply.status === "ok") finishLibrary(reply.items ?? []);
        else failLibrary(reply.error || "Could not load My Lists.");
      } catch (error) {
        if (!cancelled) failLibrary(messageOf(error));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
}

/**
 * Stream the queue's artwork while the page is visible. The Java side starts a
 * fresh prefetch on every open and the services' image caches make a re-fetch
 * of the same URLs cheap; `items.length` re-runs it after a save or a remove so
 * a new row gets its poster too.
 */
export function useLibraryArt(hidden: boolean, itemCount: number): void {
  useEffect(() => {
    if (hidden) return;
    let cancelled = false;
    void (async () => {
      try {
        const total = await refreshLibraryArt();
        if (total < 0) return;
        while (!cancelled) {
          const outstanding = await pollLibraryArt();
          if (outstanding < 0) return;
          await sleep(ART_POLL_MS);
        }
      } catch {
        // No bridge (a static preview page): the cards keep their placeholders.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hidden, itemCount]);
}

/** The libraryArt event handler: `id` is `form:sourceId`. */
export function recordLibraryArt(id: string, dataUri: string): void {
  setLibraryArt(id, dataUri);
}

// ---------------------------------------------------------------- the writes

function apply(reply: LibraryReply): void {
  if (reply.status === "ok") finishLibrary(reply.items ?? []);
  else failLibrary(reply.error || "Could not update My Lists.");
}

/** Save one record, keeping whatever the store already knows about it. */
export async function saveLibraryDraft(draft: LibraryDraft): Promise<void> {
  try {
    apply(await saveLibraryItem(draft));
  } catch (error) {
    failLibrary(messageOf(error));
  }
}

/**
 * Turn a detail page's bookmark on and off. The saved row *is* the My Lists
 * membership — storage has no separate watchlist flag — so dropping the
 * bookmark removes the row even when it is favorited; a favorite always
 * belongs to the queue.
 */
export async function toggleLibraryWatchlist(item: LibraryItem): Promise<void> {
  if (item.watchlist) {
    await removeLibraryEntry(item);
    return;
  }
  await saveLibraryDraft({ ...item, watchlist: true });
}

/** Favorites are a flag on a saved row, so clearing it keeps the row. */
export async function toggleLibraryFavorite(item: LibraryItem): Promise<void> {
  await saveLibraryDraft({ ...item, favorite: !item.favorite });
}

export async function removeLibraryEntry(item: LibraryItem): Promise<void> {
  try {
    apply(await deleteLibraryItem(itemKey(item)));
  } catch (error) {
    failLibrary(messageOf(error));
  }
}

/** The queue's advance action: want → progress → done → want. */
export async function advanceLibraryStatus(item: LibraryItem): Promise<void> {
  const status = nextStatus(item.status);
  const progress = status === "done" ? 100 : status === "want" ? 0 : item.progress || 35;
  await saveLibraryDraft({ ...item, status, progress });
}

/**
 * A detail page's save buttons, backed by the library store. The record is
 * built lazily, so nothing is composed unless the user actually saves.
 */
export interface SavedItem {
  saved: boolean;
  watchlist: boolean;
  favorite: boolean;
  toggleWatchlist: () => void;
  toggleFavorite: () => void;
}

export function useSavedItem(
  form: LibraryForm,
  id: string,
  build: () => LibraryDraft
): SavedItem {
  const key = libraryKey(form, id);
  // `find` returns the stored row itself, so the reference is stable while the
  // library does not change and useSyncExternalStore does not loop.
  const item = useStore((state) => state.library.items.find((row) => itemKey(row) === key) ?? null);

  const toggle = (which: "watchlist" | "favorite") => {
    if (item) {
      void (which === "favorite" ? toggleLibraryFavorite(item) : toggleLibraryWatchlist(item));
      return;
    }
    // First save: a brand-new row starts on Want to, and it is always the
    // My Lists membership — starring an unsaved item puts it in the queue too,
    // so the bookmark reads pressed on every stored row.
    void saveLibraryDraft({
      ...build(),
      status: "want",
      progress: 0,
      watchlist: true,
      favorite: which === "favorite",
    });
  };

  return {
    saved: item !== null,
    watchlist: item?.watchlist ?? false,
    favorite: item?.favorite ?? false,
    toggleWatchlist: () => toggle("watchlist"),
    toggleFavorite: () => toggle("favorite"),
  };
}
