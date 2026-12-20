import { useEffect } from "react";
import {
  deleteCollection as deleteCollectionCommand,
  deleteLibraryItem,
  loadLibrary,
  pollLibraryArt,
  refreshLibraryArt,
  saveCollection,
  saveLibraryItem,
  setCollectionMember,
} from "../bridge/commands";
import {
  dropLibraryItem,
  failLibrary,
  finishLibrary,
  restoreLibrary,
  setCollectionMembership,
  setLibraryArt,
  startLibraryLoad,
  upsertLibraryItem,
} from "../app/actions";
import { getState, useStore } from "../app/store";
import type { Collection, LibraryForm, LibraryItem } from "../app/types";
import type { CollectionAccent, LibraryDraft, LibraryReply } from "../bridge/types";
import { itemKey, libraryKey, nextStatus } from "../lib/library";
import { streamArt } from "../lib/artStream";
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

/**
 * The newest library write owns the store. Commands are serialized on the Java
 * UI thread and each reply carries the whole queue, so an older reply is
 * already represented by the newest one and must not overwrite it.
 */
let writeSeq = 0;

/** Read the library once per page load. */
export function useLibrary(): void {
  useEffect(() => {
    let cancelled = false;
    const seq = writeSeq;
    void (async () => {
      startLibraryLoad();
      try {
        const reply = await loadLibrary();
        if (cancelled || seq !== writeSeq) return;
        if (reply.status === "ok") {
          finishLibrary(reply.items ?? [], reply.collections ?? []);
        } else {
          failLibrary(reply.error || "Could not load My Saved.");
        }
      } catch (error) {
        if (!cancelled && seq === writeSeq) failLibrary(messageOf(error));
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
    // The library drain counts every poster it arms, so its return value
    // cannot say "everything landed": the store answers that, and stops the
    // retries once the last blank card fills.
    void streamArt({
      arm: refreshLibraryArt,
      poll: pollLibraryArt,
      stale: () => cancelled,
      pollMs: ART_POLL_MS,
      missing: libraryArtMissing,
    });
    return () => {
      cancelled = true;
    };
  }, [hidden, itemCount]);
}

/** A queued row with a poster URL but no artwork yet: a retry's reason to run. */
function libraryArtMissing(): boolean {
  const { library } = getState();
  return library.items.some(
    (item) => item.artUrl.trim() !== "" && !library.art[itemKey(item)]
  );
}

/** The libraryArt event handler: `id` is `form:sourceId`. */
export function recordLibraryArt(id: string, dataUri: string): void {
  setLibraryArt(id, dataUri);
}

// ---------------------------------------------------------------- the writes

/** The optimistic row a draft paints: the reply replaces it when it lands. */
function rowOf(draft: LibraryDraft): LibraryItem {
  return {
    id: draft.id,
    form: draft.form,
    title: draft.title,
    creator: draft.creator,
    year: draft.year,
    meta: draft.meta,
    rating: draft.rating,
    artUrl: draft.artUrl,
    overview: draft.overview,
    watchlist: draft.watchlist ?? true,
    favorite: draft.favorite ?? false,
    status: draft.status ?? "want",
    progress: draft.progress ?? 0,
    note: draft.note ?? "",
    savedAt: draft.savedAt || new Date().toISOString(),
    collectionIds: draft.collectionIds ?? [],
  };
}

async function settle(
  seq: number,
  previous: LibraryItem[],
  command: () => Promise<LibraryReply>
): Promise<void> {
  try {
    const reply = await command();
    // A newer write already painted the store, and its reply carries this one.
    if (seq !== writeSeq) return;
    if (reply.status === "ok") {
      finishLibrary(reply.items ?? [], reply.collections ?? []);
    } else {
      restoreLibrary(previous, reply.error || "Could not update your saved items.");
    }
  } catch (error) {
    if (seq !== writeSeq) return;
    restoreLibrary(previous, messageOf(error));
  }
}

/**
 * Save one record. The row is painted before the IPC round-trip so a card's
 * bookmark lights on the click itself, not one reply later — the reply then
 * replaces the optimistic row with the stored one.
 */
export async function saveLibraryDraft(draft: LibraryDraft): Promise<void> {
  const previous = getState().library.items;
  const seq = ++writeSeq;
  upsertLibraryItem(rowOf(draft));
  await settle(seq, previous, () => saveLibraryItem(draft));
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
  const key = itemKey(item);
  const previous = getState().library.items;
  const seq = ++writeSeq;
  dropLibraryItem(key);
  await settle(seq, previous, () => deleteLibraryItem(key));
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
  /** The shelves this row is filed into; empty for an unsaved or unfiled card. */
  collectionIds: number[];
  toggleWatchlist: () => void;
  toggleFavorite: () => void;
}

/** `useSavedItem` hands the same empty array to every unsaved card. */
const NO_COLLECTIONS: number[] = [];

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
    collectionIds: item?.collectionIds ?? NO_COLLECTIONS,
    toggleWatchlist: () => toggle("watchlist"),
    toggleFavorite: () => toggle("favorite"),
  };
}

// ------------------------------------------------------------- the shelves

/** What the collection page sends when it saves; blank id means "create". */
export interface CollectionDraftInput {
  id: string;
  name: string;
  accent: CollectionAccent;
  blurb: string;
}

function failed(error: unknown): LibraryReply {
  return {
    status: "error",
    error: messageOf(error),
    items: [],
    collections: [],
  };
}

/**
 * Create or rename a shelf. The reply is the whole page, so a successful save
 * also repaints the lanes; a refused name stays inline on the page instead of
 * becoming a library-wide error.
 */
export async function saveCollectionDraft(
  draft: CollectionDraftInput
): Promise<LibraryReply> {
  const seq = ++writeSeq;
  try {
    const reply = await saveCollection(draft);
    if (seq === writeSeq && reply.status === "ok") {
      finishLibrary(reply.items ?? [], reply.collections ?? []);
    }
    return reply;
  } catch (error) {
    return failed(error);
  }
}

/** Delete a shelf; its members stay saved and become unfiled. */
export async function deleteCollectionShelf(id: number): Promise<LibraryReply> {
  const seq = ++writeSeq;
  try {
    const reply = await deleteCollectionCommand(id);
    if (seq === writeSeq && reply.status === "ok") {
      finishLibrary(reply.items ?? [], reply.collections ?? []);
    }
    return reply;
  } catch (error) {
    return failed(error);
  }
}

/**
 * The collection page's checkbox. Painted before the round-trip, like the star
 * in My Lists, because it is one local SQLite write.
 */
export async function toggleCollectionMember(
  collectionId: number,
  item: LibraryItem
): Promise<void> {
  const key = itemKey(item);
  const member = !item.collectionIds.includes(collectionId);
  const previous = getState().library.items;
  const seq = ++writeSeq;
  setCollectionMembership(key, collectionId, member);
  await settle(seq, previous, () => setCollectionMember({ collectionId, key, member }));
}

/**
 * The card menu's tick. A row that already exists simply toggles its shelf,
 * star untouched. An unsaved card is first saved to My Lists (`favorite:
 * false`), then filed, so right-clicking a browse card can put a plain save in
 * a collection without starring it.
 */
export async function toggleCardCollection(
  draft: LibraryDraft,
  collectionId: number
): Promise<void> {
  const key = libraryKey(draft.form, draft.id);
  const current =
    getState().library.items.find((row) => itemKey(row) === key) ?? null;
  if (current) {
    await toggleCollectionMember(collectionId, current);
    return;
  }
  await saveLibraryDraft({
    ...draft,
    watchlist: true,
    favorite: false,
    status: "want",
    progress: 0,
  });
  const created =
    getState().library.items.find((row) => itemKey(row) === key) ?? null;
  if (created) await toggleCollectionMember(collectionId, created);
}

const NEW_ACCENTS: CollectionAccent[] = ["violet", "pink", "cyan", "lime"];

/**
 * The card menu's inline create: save the shelf, then file the card in the
 * shelf the reply just created. The new id is the one that was not there
 * before, so a duplicate name (refused) cannot be mistaken for a new shelf.
 */
export async function createCollectionWith(
  name: string,
  draft: LibraryDraft
): Promise<LibraryReply> {
  const before = new Set(getState().library.collections.map((collection) => collection.id));
  const accent = NEW_ACCENTS[before.size % NEW_ACCENTS.length] ?? "violet";
  const reply = await saveCollectionDraft({
    id: "",
    name: name.trim(),
    accent,
    blurb: "",
  });
  if (reply.status !== "ok") return reply;
  const created = reply.collections.find((collection) => !before.has(collection.id));
  if (created) await toggleCardCollection(draft, created.id);
  return reply;
}

/** The shelves, for a page that only needs the list. */
export function useCollections(): Collection[] {
  return useStore((state) => state.library.collections);
}
