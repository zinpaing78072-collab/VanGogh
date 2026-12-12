import { useEffect, useRef, useState } from "react";
import { noticeMyBooks, selectMyBook } from "../../app/actions";
import { useStore } from "../../app/store";
import type { LocalBook, LocalBookFile } from "../../app/types";
import { chooseBookFile, chooseBookFolder } from "../../bridge/commands";
import {
  linkMyBook,
  loadBookFiles,
  removeMyBook,
  saveBookProgress,
  selectBookFile,
} from "../../hooks/useMyBooks";
import { cn } from "../../lib/cn";
import { messageOf } from "../../lib/format";
import {
  STATE_HINTS,
  STATE_LABELS,
  baseName,
  dateLabel,
  fileLabel,
  monogram,
  percentLabel,
  progressLabel,
  readLabel,
  readerUrl,
  resumePage,
} from "../../lib/myBooks";
import { readReaderPrefs, writeReaderPrefs, type ReaderPrefs } from "../../lib/readerPrefs";
import { PdfReader } from "./PdfReader";

/**
 * One book in My Books, opened from the shelf.
 *
 * The identity comes from the row (a catalogue cover, or a monogram for a local
 * import). The reading tile leads with progress, and Read opens the PDF in the
 * in-app reader at the page the row stored. A folder row lists every PDF it
 * found in the picker, so a folder of books is one row with a chosen reader
 * file; a single-file row keeps its one entry.
 *
 * Linking never copies: the picked path is written onto the row and every
 * later read addresses the row by key.
 */

const READ = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 6.5C10.5 5.2 8.3 4.5 5.5 4.5H3v13h2.5c2.8 0 5 .7 6.5 2 1.5-1.3 3.7-2 6.5-2H21v-13h-2.5c-2.8 0-5 .7-6.5 2z" />
    <path d="M12 6.5v13" />
  </svg>
);

const FILE = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 2h8l4 4v16H6z" />
    <path d="M14 2v4h4M9 13h6M9 17h6" />
  </svg>
);

const FOLDER = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h4l2 2.5h7A2.5 2.5 0 0 1 21 10v7.5A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z" />
  </svg>
);

const TRASH = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
  </svg>
);

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="mb-stat">
      <span className="mb-stat-label">{label}</span>
      <strong className="mb-stat-value">{value}</strong>
      <span className="mb-stat-sub">{sub}</span>
    </div>
  );
}

export function MyBookDetail({ book }: { book: LocalBook }) {
  const baseUrl = useStore((state) => state.myBooks.baseUrl);
  const [busy, setBusy] = useState<"file" | "folder" | "select" | null>(null);
  const [files, setFiles] = useState<LocalBookFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);
  const [readerOpen, setReaderOpen] = useState(false);
  // The reader's display choices live here because a widened pane drops the
  // detail rail, so the stage and the reader must agree on the same choice.
  const [readerPrefs, setReaderPrefs] = useState<ReaderPrefs>(readReaderPrefs);
  const [readerHidden, setReaderHidden] = useState(false);
  const readerRef = useRef<HTMLDivElement>(null);

  const ready = book.state === "ready";
  const cover = Boolean(book.coverUrl) && !coverFailed;
  const meta = [book.author, book.year ? String(book.year) : ""].filter(Boolean).join(" · ");
  const readUrl = ready && book.file ? readerUrl(baseUrl, book.file) : "";
  const stage = !readerOpen
    ? "closed"
    : readerHidden
      ? "collapsed"
      : readerPrefs.fullWidth
        ? "wide"
        : "split";

  const changeReaderPrefs = (patch: Partial<ReaderPrefs>) => {
    setReaderPrefs((current) => {
      const next = { ...current, ...patch };
      writeReaderPrefs(next);
      return next;
    });
  };

  const closeReader = () => {
    setReaderHidden(false);
    setReaderOpen(false);
  };

  // Opening the reader scrolls it under the sticky bar. The detail tiles stay
  // below, so the page never feels like it left the book.
  useEffect(() => {
    if (!readerOpen) return;
    readerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [readerOpen]);

  // The picker belongs to the file: reload when the linked file or folder
  // changes (a re-link replaces every entry), never on a progress reload.
  useEffect(() => {
    if (!book.folder && !book.file) return;
    let cancelled = false;
    const load = async () => {
      setFilesLoading(true);
      const next = await loadBookFiles(book.key);
      if (cancelled) return;
      setFiles(next);
      setFilesLoading(false);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [book.key, book.folder, book.file]);

  // Keep the stored file visible until the list answers, so the select never
  // paints a blank value on a ready row.
  const pickerFiles =
    book.file && !files.some((file) => file.path === book.file)
      ? [
          ...files,
          {
            path: book.file,
            name: baseName(book.file),
            relative: baseName(book.file),
            custom: true,
            selected: true,
            recommended: false,
          },
        ]
      : files;
  const selectedFile = book.file || "";

  const linkFile = async () => {
    setBusy("file");
    try {
      const path = await chooseBookFile(book.folder ?? undefined);
      if (path) await linkMyBook(book.key, path);
    } catch (error) {
      noticeMyBooks(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  const linkFolder = async () => {
    setBusy("folder");
    try {
      const path = await chooseBookFolder();
      if (path) await linkMyBook(book.key, path);
    } catch (error) {
      noticeMyBooks(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  const selectFile = async (path: string) => {
    if (!path || path === book.file || busy !== null) return;
    setBusy("select");
    try {
      const next = await selectBookFile(book.key, path);
      if (next) setFiles(next);
    } finally {
      setBusy(null);
    }
  };

  return (
    <article
      className="mb-detail-page"
      id="myBookDetail"
      data-book={book.key}
      data-state={book.state}
      aria-labelledby="mbDetailTitle"
    >
      <div className="mb-detail-backrow">
        <button
          type="button"
          className="mb-back"
          data-action="back-to-library"
          onClick={() => selectMyBook(null)}
        >
          <span aria-hidden="true">←</span> My Books
        </button>
        <span className="mb-detail-source">Local PDF · nothing is copied</span>
      </div>

      <div className="mb-stage" data-reader={stage}>
        {readerOpen && readUrl ? (
          <div className="mb-reader-wrap" ref={readerRef}>
            <PdfReader
              key={book.key}
              url={readUrl}
              title={book.title}
              initialPage={resumePage(book)}
              prefs={readerPrefs}
              onPrefsChange={changeReaderPrefs}
              hidden={readerHidden}
              onHiddenChange={setReaderHidden}
              onClose={closeReader}
              onSave={(page, pageCount) => {
                void saveBookProgress(book.key, page, pageCount);
              }}
            />
          </div>
        ) : null}

        <div className="mb-bento">
          <div className="mb-tile mb-tile-cover mb-hero">
            <div className="mb-hero-cover">
              <span className="mb-hero-fallback" aria-hidden="true">
                {monogram(book.title)}
              </span>
              {cover ? (
                <img
                  className="mb-hero-cover-img"
                  alt={`${book.title} cover`}
                  src={book.coverUrl}
                  onError={() => setCoverFailed(true)}
                />
              ) : null}
            </div>
          </div>

          <div className="mb-tile mb-tile-ident mb-hero-copy">
            <p className="mb-kicker">In My Books</p>
            <h1 className="mb-detail-title" id="mbDetailTitle">
              {book.title}
            </h1>
            <p className="mb-detail-meta">{meta || "Local PDF"}</p>

            <div className="mb-badges">
              <span className={cn("mb-state-pill", `state-${book.state}`)}>
                {STATE_LABELS[book.state]}
              </span>
              {book.progress > 0 ? (
                <span className="mb-progress-pill">{percentLabel(book.progress)} read</span>
              ) : null}
            </div>

            <div className="mb-detail-actions">
              <button
                type="button"
                className="mb-action mb-action-primary mb-read"
                data-action="read"
                disabled={!readUrl || busy !== null}
                aria-expanded={readerOpen}
                title={
                  readUrl
                    ? readerOpen
                      ? "Close the reader"
                      : `Read ${book.title}`
                    : book.file
                      ? "The reader server did not start"
                      : STATE_HINTS[book.state]
                }
                aria-label={readerOpen ? "Close reader" : `Read ${book.title}`}
                onClick={() => {
                  if (readerOpen) closeReader();
                  else setReaderOpen(true);
                }}
              >
                {READ}
                {readerOpen ? "Close reader" : book.lastPage > 0 ? "Continue reading" : "Read"}
              </button>
              <button
                type="button"
                className="mb-action"
                data-action="link-file"
                disabled={busy !== null}
                onClick={() => void linkFile()}
              >
                {FILE}
                {book.file && !book.folder ? "Re-link PDF" : "Link PDF"}
              </button>
              <button
                type="button"
                className="mb-action"
                data-action="link-folder"
                disabled={busy !== null}
                onClick={() => void linkFolder()}
              >
                {FOLDER}
                {book.folder ? "Re-link folder" : "Link folder"}
              </button>
              <button
                type="button"
                className="mb-action mb-action-quiet"
                data-action="remove"
                title="Remove from My Books (the PDF stays on disk)"
                aria-label={`Remove ${book.title} from My Books`}
                onClick={() => void removeMyBook(book.key)}
              >
                {TRASH}
              </button>
            </div>

            {!readUrl && ready ? (
              <p className="mb-read-hint">
                The local reader server is unavailable, so this PDF cannot open right now.
              </p>
            ) : null}
            {!ready ? <p className="mb-read-hint">{STATE_HINTS[book.state]}</p> : null}
          </div>

          <section className="mb-tile mb-tile-facts" aria-label="Reading progress">
            <header className="mb-panel-head">
              <h2>Reading</h2>
              <span>At a glance</span>
            </header>
            <div className="mb-stats">
              <Stat
                label="Progress"
                value={progressLabel(book)}
                sub={
                  book.lastPage > 0
                    ? `${percentLabel(book.progress)} of this PDF read`
                    : book.pageCount > 0
                      ? "Open the reader to begin"
                      : "Open the PDF to count pages"
                }
              />
              <Stat
                label="Last read"
                value={book.lastReadAt ? dateLabel(book.lastReadAt) : "Never"}
                sub={readLabel(book.lastReadAt)}
              />
              <Stat
                label="Added to My Books"
                value={dateLabel(book.addedAt)}
                sub="Referenced in place"
              />
            </div>
          </section>

          <section className="mb-tile mb-tile-file" aria-labelledby="mbFileHeading">
            <header className="mb-panel-head">
              <h2 id="mbFileHeading">PDF</h2>
              <span>On this machine</span>
            </header>
            <p className={cn("mb-detail-state", `state-${book.state}`)}>
              {STATE_LABELS[book.state]}
              <span>{STATE_HINTS[book.state]}</span>
            </p>
            <dl className="mb-paths">
              <div>
                <dt>Folder</dt>
                <dd className={cn("mb-path", !book.folder && "empty")}>
                  {book.folder || "Single file"}
                </dd>
              </div>
              <div>
                <dt>Current PDF</dt>
                <dd className={cn("mb-path", !book.file && "empty")}>
                  {book.file ? baseName(book.file) : "None selected"}
                </dd>
              </div>
            </dl>

            <div className="mb-file">
              <label className="mb-file-label" htmlFor="mbFileSelect">
                Reader file
              </label>
              <div className="mb-file-row">
                <select
                  className="mb-file-select"
                  id="mbFileSelect"
                  data-action="reader-file"
                  aria-label={`PDF file for ${book.title}`}
                  value={selectedFile}
                  disabled={filesLoading || pickerFiles.length === 0 || busy !== null}
                  onChange={(event) => void selectFile(event.target.value)}
                >
                  {pickerFiles.length === 0 ? (
                    <option value="">
                      {filesLoading ? "Looking for PDFs…" : "No PDF found"}
                    </option>
                  ) : null}
                  {pickerFiles.map((file) => (
                    <option key={file.path} value={file.path} title={file.path}>
                      {fileLabel(file)}
                    </option>
                  ))}
                </select>
              </div>
              <p className="mb-file-hint">
                {book.folder
                  ? `${pickerFiles.length} PDF${pickerFiles.length === 1 ? "" : "s"} found. Read opens the selected one.`
                  : book.file
                    ? "This row reads one PDF. Link a folder to offer a picker."
                    : "Link a PDF or a folder of PDFs to start reading."}
              </p>
            </div>
          </section>

          <section className="mb-tile mb-tile-progress" aria-labelledby="mbProgressHeading">
            <header className="mb-panel-head">
              <h2 id="mbProgressHeading">This PDF</h2>
              <span>Reader state</span>
            </header>
            <dl className="mb-paths">
              <div>
                <dt>Pages</dt>
                <dd>{book.pageCount > 0 ? String(book.pageCount) : "Unknown until opened"}</dd>
              </div>
              <div>
                <dt>Last page</dt>
                <dd>{book.lastPage > 0 ? String(book.lastPage) : "Not started"}</dd>
              </div>
              <div>
                <dt>Percent</dt>
                <dd>
                  <span className="mb-progress-track mb-progress-large" aria-hidden="true">
                    <span className="mb-progress-fill" style={{ width: percentLabel(book.progress) }} />
                  </span>
                  <span className="mb-progress-caption">{percentLabel(book.progress)}</span>
                </dd>
              </div>
            </dl>
          </section>
        </div>
      </div>

      <p className="mb-note">
        My Books references each PDF where it lives. Removing a row never deletes or moves the
        file, and reading progress stays with the row.
      </p>
    </article>
  );
}
