import { useState } from "react";
import {
  clearMyBooksNotice,
  openProfile,
  openSettings,
  selectMyBook,
} from "../../app/actions";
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
import { LibraryNavBar } from "../shell/LibraryNavBar";
import { MyBookDetail } from "./MyBookDetail";

/**
 * My Books — the local PDF library.
 *
 * A row is either a catalogue book (added from its detail page) or a direct
 * import of one PDF / a folder of PDFs. Nothing is copied: the row references
 * the file where it lives, and the reader fetches it from the loopback server.
 * The nav bar switches the shelf's lane, carries the + import popover and the
 * account menu, and stays above an open book too. A lane is a filter on the
 * shelf, so choosing one leaves the open book and shows that lane. The grid is
 * the library; a card opens its own reading detail, which owns the PDF picker
 * and the reader.
 *
 * Both import routes use the native picker. The page sends the chosen path
 * once; every later read addresses the row by key and the file comes from the
 * database.
 */

type BookLane = "shelf" | "reading" | "unread";

const LANES: { id: BookLane; label: string }[] = [
  { id: "shelf", label: "Shelf" },
  { id: "reading", label: "Reading" },
  { id: "unread", label: "To read" },
];

const LANE_TITLES: Record<BookLane, string> = {
  shelf: "Your shelf",
  reading: "Reading now",
  unread: "To read",
};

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

export function MyBooksView({ hidden, collapsed }: { hidden: boolean; collapsed: boolean }) {
  useMyBooks();
  const status = useStore((state) => state.myBooks.status);
  const error = useStore((state) => state.myBooks.error);
  const notice = useStore((state) => state.myBooks.notice);
  const rows = useStore((state) => state.myBooks.rows);
  const selected = useSelectedBook();
  const [adding, setAdding] = useState<"file" | "folder" | null>(null);
  const [lane, setLane] = useState<BookLane>("shelf");

  const sorted = sortBooks(rows);
  const unlinked = rows.filter((row) => row.state !== "ready").length;
  const reading = rows.filter((row) => row.lastPage > 0 && row.progress < 1).length;
  const unread = rows.filter((row) => row.lastPage === 0).length;
  const visible = sorted.filter((row) =>
    lane === "reading"
      ? row.lastPage > 0 && row.progress < 1
      : lane === "unread"
        ? row.lastPage === 0
        : true
  );

  const summary = rows.length
    ? lane === "reading"
      ? `${reading} book${reading === 1 ? "" : "s"} in progress`
      : lane === "unread"
        ? `${unread} book${unread === 1 ? "" : "s"} waiting to be opened`
        : `${rows.length} book${rows.length === 1 ? "" : "s"}` +
          (reading ? ` · ${reading} in progress` : "") +
          (unlinked ? ` · ${unlinked} needing a PDF` : " · every book ready")
    : "PDFs on this machine, indexed in place.";

  const emptyCopy =
    lane === "reading"
      ? { title: "Nothing in progress", text: "Open a book and the reader records the page it stops on." }
      : lane === "unread"
        ? { title: "Every book is started", text: "Open a book to begin; its page is remembered from then on." }
        : {
            title: error ? "The index is unavailable" : "No books yet",
            text: "Add a PDF or a folder of PDFs, or open a book from the Books form and press Add to My Books.",
          };

  // A lane is the shelf's filter, so picking one also leaves an open book. The
  // detail used to swallow the click: the lane changed while the detail stayed,
  // so the bar's Reading and To read items looked dead.
  const pickLane = (id: string) => {
    setLane(id as BookLane);
    if (selected) selectMyBook(null);
  };

  const backToShelf = () => {
    setLane("shelf");
    if (selected) selectMyBook(null);
  };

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
    <section className={cn("mb-view", hidden && "hidden")} id="myBooksView">
      <LibraryNavBar
        tag="BOOKS"
        label="My Books"
        collapsed={collapsed}
        items={LANES.map((item) => ({
          ...item,
          count:
            item.id === "shelf" ? rows.length : item.id === "reading" ? reading : unread,
        }))}
        active={lane}
        onSelect={pickLane}
        onHome={backToShelf}
        add={{
          label: "Add books",
          eyebrow: "ADD TO MY BOOKS",
          heading: "Add a PDF or a folder",
          actions: [
            {
              id: "addBookFile",
              label: adding === "file" ? "Adding…" : "Add a PDF",
              hint: "One file, referenced where it lives",
              disabled: adding !== null,
              primary: true,
              onClick: () => void addFile(),
            },
            {
              id: "addBookFolder",
              label: adding === "folder" ? "Adding…" : "Add a folder",
              hint: "Every PDF inside becomes a shelf row",
              disabled: adding !== null,
              onClick: () => void addFolder(),
            },
          ],
          note: adding
            ? "Waiting for the picker…"
            : "Folders are scanned recursively; nothing is copied into the app.",
        }}
        notes={[
          {
            title: rows.length ? "Local library indexed" : "No PDFs indexed yet",
            text: rows.length
              ? `${rows.length} book${rows.length === 1 ? "" : "s"} · ${reading} in progress`
              : "Add a PDF with +. Every row references the file where it lives.",
            time: "now",
          },
          {
            title: "Add books with +",
            text: "A PDF or a folder of PDFs is linked in place; reading progress stays with the row.",
            time: "tip",
          },
        ]}
        onProfile={openProfile}
        onSettings={openSettings}
      />

      <main className="container mb-container">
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
          <section className="mb-library" aria-labelledby="mbLibraryHeading">
            <header className="mb-shelf-head">
              <p className="mb-kicker">Library</p>
              <h1 className="mb-title">My Books</h1>
              <p className="mb-sub" id="mbShelfSummary">
                {summary}
              </p>
            </header>

            <h2 className="mb-library-heading" id="mbLibraryHeading">
              {LANE_TITLES[lane]}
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
                <strong>{emptyCopy.title}</strong>
                <p>{emptyCopy.text}</p>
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
        )}
      </main>
    </section>
  );
}
