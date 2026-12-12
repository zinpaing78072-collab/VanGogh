import { useEffect, useState } from "react";
import {
  addLocalBook,
  addLocalBookFile,
  addLocalBookFolder,
  linkLocalBook,
  loadLocalBookFiles,
  loadLocalBooks,
  removeLocalBook,
  saveLocalBookProgress,
  selectLocalBookFile,
} from "../bridge/commands";
import {
  clearMyBooksNotice,
  failMyBooks,
  finishMyBooks,
  noticeMyBooks,
  startMyBooksLoad,
} from "../app/actions";
import { useStore } from "../app/store";
import type {
  LocalBook,
  LocalBookDraft,
  LocalBookFile,
  LocalBookFilesReply,
  LocalBooksReply,
} from "../bridge/types";
import { messageOf } from "../lib/format";

/**
 * My Books lifecycle.
 *
 * Every command is a synchronous SQLite/bounded-disk call on the Java side,
 * and each write answers with the whole reloaded library, so there is no
 * drain: the reply replaces the rows. The reply also carries the loopback
 * reader server's base URL, which the PDF pane uses to fetch the selected file.
 * A failed write keeps the rows on screen and reports one line.
 */

/** The newest write owns the store, like `useLibrary`'s sequence. */
let writeSeq = 0;

function apply(reply: LocalBooksReply, fallback: string): void {
  if (reply.status === "ok") finishMyBooks(reply.books ?? [], reply.baseUrl ?? "");
  else noticeMyBooks(reply.error || fallback);
}

/** Read the index once per page load. */
export function useMyBooks(): void {
  useEffect(() => {
    let cancelled = false;
    const seq = writeSeq;
    void (async () => {
      startMyBooksLoad();
      try {
        const reply = await loadLocalBooks();
        if (cancelled || seq !== writeSeq) return;
        if (reply.status === "ok") {
          finishMyBooks(reply.books ?? [], reply.baseUrl ?? "");
        } else {
          failMyBooks(reply.error || "Could not load My Books.");
        }
      } catch (error) {
        if (!cancelled && seq === writeSeq) failMyBooks(messageOf(error));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
}

async function write(
  command: () => Promise<LocalBooksReply>,
  fallback: string
): Promise<boolean> {
  const seq = ++writeSeq;
  clearMyBooksNotice();
  try {
    const reply = await command();
    if (seq !== writeSeq) return reply.status === "ok";
    apply(reply, fallback);
    return reply.status === "ok";
  } catch (error) {
    if (seq === writeSeq) noticeMyBooks(messageOf(error));
    return false;
  }
}

/** The detail page's pill: a catalogue book starts unlinked. */
export function addBookToMyBooks(draft: LocalBookDraft): Promise<boolean> {
  return write(() => addLocalBook(draft), "Could not add this book.");
}

/** A picked PDF becomes one already-linked row. */
export function addFileToMyBooks(path: string): Promise<boolean> {
  return write(() => addLocalBookFile(path), "Could not add that PDF.");
}

/** A picked folder becomes one row with its best PDF selected. */
export function addFolderToMyBooks(path: string): Promise<boolean> {
  return write(() => addLocalBookFolder(path), "Could not add that folder.");
}

/** Link or re-link one row to a PDF or a folder of PDFs. */
export function linkMyBook(key: string, path: string): Promise<boolean> {
  return write(() => linkLocalBook(key, path), "Could not link that PDF.");
}

/** Drops the row; the PDF on disk is untouched. */
export function removeMyBook(key: string): Promise<boolean> {
  return write(() => removeLocalBook(key), "Could not remove this book.");
}

/**
 * The picker's entries: every PDF in the row's folder, or the single file a
 * single-file row carries. A failed read is not a page failure — the detail
 * keeps the file it already has and reports one line.
 */
export async function loadBookFiles(key: string): Promise<LocalBookFile[]> {
  const seq = writeSeq;
  try {
    const reply = await loadLocalBookFiles(key);
    if (seq !== writeSeq) return reply.files ?? [];
    if (reply.status === "ok") {
      finishMyBooks(reply.books ?? []);
      return reply.files ?? [];
    }
    noticeMyBooks(reply.error || "Could not list this book's PDFs.");
    return [];
  } catch (error) {
    noticeMyBooks(messageOf(error));
    return [];
  }
}

/** Switches the reader to another PDF in the picker. */
export async function selectBookFile(
  key: string,
  path: string
): Promise<LocalBookFile[] | null> {
  const seq = ++writeSeq;
  clearMyBooksNotice();
  try {
    const reply: LocalBookFilesReply = await selectLocalBookFile(key, path);
    if (seq !== writeSeq) return reply.status === "ok" ? reply.files ?? [] : null;
    if (reply.status === "ok") {
      finishMyBooks(reply.books ?? []);
      return reply.files ?? [];
    }
    noticeMyBooks(reply.error || "Could not select that PDF.");
    return null;
  } catch (error) {
    if (seq === writeSeq) noticeMyBooks(messageOf(error));
    return null;
  }
}

/**
 * Records where the reader stopped. Called on page turns and when the reader
 * closes; the reply reloads the library so the card's progress matches without
 * a second round-trip. A failure is a notice, never a broken reader.
 */
export function saveBookProgress(
  key: string,
  page: number,
  pageCount: number
): Promise<boolean> {
  return write(
    () => saveLocalBookProgress(key, page, pageCount),
    "Could not save reading progress."
  );
}

/**
 * Whether one catalogue book is in My Books, and the pill's add action.
 * `find` returns the stored row itself, so the reference is stable while the
 * index does not change and the external-store read does not loop.
 */
export interface MyBookEntry {
  added: boolean;
  busy: boolean;
  add: () => void;
}

export function useMyBook(key: string, build: () => LocalBookDraft): MyBookEntry {
  const added = useStore((state) => state.myBooks.rows.some((row) => row.key === key));
  const [busy, setBusy] = useState(false);

  return {
    added,
    busy,
    add: () => {
      if (added || busy) return;
      setBusy(true);
      void addBookToMyBooks(build()).finally(() => setBusy(false));
    },
  };
}

/** The selected row, for the detail pane. */
export function useSelectedBook(): LocalBook | null {
  return useStore(
    (state) => state.myBooks.rows.find((row) => row.key === state.myBooks.selectedKey) ?? null
  );
}
