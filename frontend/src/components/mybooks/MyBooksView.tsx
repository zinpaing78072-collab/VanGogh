import { useState } from "react";
import { clearMyBooksNotice, selectMyBook } from "../../app/actions";
import { useStore } from "../../app/store";
import type { LocalBook } from "../../app/types";
import { chooseBookFile, chooseBookFolder } from "../../bridge/commands";
import {
  addFileToMyBooks,
  addFolderToMyBooks,
  useMyBooks,
  useSelectedBook,
} from "../../hooks/useMyBooks";
import { cn } from "../../lib/cn";
import { messageOf } from "../../lib/format";
import {
  STATE_LABELS,
  monogram,
  percentLabel,
  progressLabel,
  sortBooks,
} from "../../lib/myBooks";
import { MyBookDetail } from "./MyBookDetail";

/**
 * My Books — the local PDF library.
 *
 * A row is either a catalogue book (added from its detail page) or a direct
 * import of one PDF / a folder of PDFs. Nothing is copied: the row references
 * the file where it lives, and the reader fetches it from the loopback server.
 * The grid is the library; a card opens its own reading detail, which owns the
 * PDF picker and the reader.
 *
 * Both import routes use the native picker. The page sends the chosen path
 * once; every later read addresses the row by key and the file comes from the
 * database.
 */

const FILE = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M6 2h8l4 4v16H6z" />
    <path d="M14 2v4h4M9 13h6M9 17h6" />
  </svg>
);

const FOLDER = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h4l2 2.5h7A2.5 2.5 0 0 1 21 10v7.5A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z" />
  </svg>
);

function CardArt({ book }: { book: LocalBook }) {
  const [failed, setFailed] = useState(false);
  const show = Boolean(book.coverUrl) && !failed;
  return (
    <span className="mb-card-art">
      <span className="mb-card-fallback" aria-hidden="true">
        {monogram(book.title)}
      </span>
      {show ? (
        <img
          className="mb-card-img"
          alt=""
          src={book.coverUrl}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : null}
      <span className={cn("mb-state", `state-${book.state}`)}>
        {STATE_LABELS[book.state]}
      </span>
    </span>
  );
}

function Card({ book, onOpen }: { book: LocalBook; onOpen: () => void }) {
  const meta = [book.author, book.year ? String(book.year) : ""].filter(Boolean).join(" · ");
  const progress = progressLabel(book);
  const percent = percentLabel(book.progress);
  return (
    <article className={cn("mb-card", book.state === "ready" && "is-ready")} data-book={book.key} data-state={book.state}>
      <button
        type="button"
        className="mb-card-open"
        aria-label={`${book.title}, ${STATE_LABELS[book.state]}, ${progress}`}
        onClick={onOpen}
      >
        <CardArt book={book} />
        <span className="mb-card-copy">
          <span className="mb-card-title">{book.title}</span>
          <span className="mb-card-meta">{meta || "Local PDF"}</span>
          <span className="mb-card-progress">
            <span className="mb-card-progress-text">{progress}</span>
            <span className="mb-progress-track" aria-hidden="true">
              <span className="mb-progress-fill" style={{ width: percent }} />
            </span>
          </span>
        </span>
      </button>
    </article>
  );
}

export function MyBooksView({ hidden }: { hidden: boolean }) {
  useMyBooks();
  const status = useStore((state) => state.myBooks.status);
  const error = useStore((state) => state.myBooks.error);
  const notice = useStore((state) => state.myBooks.notice);
  const rows = useStore((state) => state.myBooks.rows);
  const selected = useSelectedBook();
  const [adding, setAdding] = useState<"file" | "folder" | null>(null);

  const visible = sortBooks(rows);
  const unlinked = rows.filter((row) => row.state !== "ready").length;
  const reading = rows.filter((row) => row.lastPage > 0).length;

  const addFile = async () => {
    setAdding("file");
    try {
      const path = await chooseBookFile();
      if (path) await addFileToMyBooks(path);
    } catch (pickerError) {
      console.error(messageOf(pickerError));
    } finally {
      setAdding(null);
    }
  };

  const addFolder = async () => {
    setAdding("folder");
    try {
      const path = await chooseBookFolder();
      if (path) await addFolderToMyBooks(path);
    } catch (pickerError) {
      console.error(messageOf(pickerError));
    } finally {
      setAdding(null);
    }
  };

  return (
    <main className={cn("container", "mb-container", hidden && "hidden")} id="myBooksView">
      {error ? (
        <div className="mb-message mb-message-error" id="myBooksError">
          <strong>Could not load My Books</strong>
          <span>{error}</span>
        </div>
      ) : null}

      {notice ? (
        <div className="mb-message" id="myBooksNotice" role="status">
          <span>{notice}</span>
          <button type="button" className="mb-message-close" onClick={clearMyBooksNotice}>
            Dismiss
          </button>
        </div>
      ) : null}

      {selected ? (
        <MyBookDetail key={selected.key} book={selected} />
      ) : (
        <>
          <header className="mb-topbar">
            <div className="mb-topbar-copy">
              <p className="mb-kicker">Library</p>
              <h1 className="mb-title">My Books</h1>
              <p className="mb-sub">
                {rows.length
                  ? `${rows.length} book${rows.length === 1 ? "" : "s"}` +
                    (reading ? ` · ${reading} in progress` : "") +
                    (unlinked ? ` · ${unlinked} needing a PDF` : " · every book ready")
                  : "PDFs on this machine, indexed in place."}
              </p>
            </div>
            <div className="mb-topbar-actions">
              <button
                type="button"
                className="mb-action mb-action-primary"
                id="addBookFile"
                disabled={adding !== null}
                onClick={() => void addFile()}
              >
                {FILE}
                {adding === "file" ? "Adding…" : "Add a PDF"}
              </button>
              <button
                type="button"
                className="mb-action"
                id="addBookFolder"
                disabled={adding !== null}
                onClick={() => void addFolder()}
              >
                {FOLDER}
                {adding === "folder" ? "Adding…" : "Add a folder"}
              </button>
            </div>
          </header>

          <section className="mb-library" aria-labelledby="mbLibraryHeading">
            <h2 className="mb-library-heading" id="mbLibraryHeading">
              Your shelf
              <span>{visible.length}</span>
            </h2>

            {status === "loading" && rows.length === 0 ? (
              <div className="mb-grid" aria-busy="true">
                {Array.from({ length: 6 }, (_, index) => (
                  <div key={index} className="mb-card mb-card-skeleton">
                    <span className="mb-card-art" />
                    <span className="mb-card-copy">
                      <span className="skeleton-line" style={{ width: "72%" }} />
                      <span className="skeleton-line" style={{ width: "46%" }} />
                    </span>
                  </div>
                ))}
              </div>
            ) : null}

            {status !== "loading" && visible.length === 0 ? (
              <div className="mb-empty" id="myBooksEmpty">
                <strong>{error ? "The index is unavailable" : "No books yet"}</strong>
                <p>
                  Add a PDF or a folder of PDFs, or open a book from the Books form and press{" "}
                  <b>Add to My Books</b>.
                </p>
              </div>
            ) : null}

            {visible.length ? (
              <div className="mb-grid" id="myBooksGrid">
                {visible.map((book) => (
                  <Card key={book.key} book={book} onOpen={() => selectMyBook(book.key)} />
                ))}
              </div>
            ) : null}
          </section>
        </>
      )}
    </main>
  );
}
