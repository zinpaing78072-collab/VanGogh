import { useEffect, useRef, useState } from "react";
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useEscape } from "../../hooks/useEscape";
import { cn } from "../../lib/cn";
import { messageOf } from "../../lib/format";
import {
  readReaderPrefs,
  writeReaderPrefs,
  type ReaderLayout,
  type ReaderPaper,
  type ReaderPrefs,
} from "../../lib/readerPrefs";

/**
 * The in-app PDF reader, inline in a book's detail page.
 *
 * PDF.js paints the current page into a canvas; the toolbar turns pages, jumps
 * to a page and zooms. The reader is a section of the detail page rather than a
 * modal: opening it scrolls it into view and leaves the catalogue tiles below.
 *
 * The settings popover carries the display choices: the pane can take the whole
 * column, the page can fit its width or the whole frame, and the paper can keep
 * the skin's grade, go light, or show the PDF's original colours. Those
 * preferences persist across books (see `lib/readerPrefs`).
 *
 * Progress is written when the user turns a page and once more when the reader
 * closes. The page count comes from the document itself, so the first read
 * records it for the shelf's progress bar.
 */

// The bundled worker is served as an asset; pointing the library at its built
// URL keeps PDF.js off the main thread without a CDN dependency.
GlobalWorkerOptions.workerSrc = workerUrl;

const MIN_ZOOM = 0.6;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.2;
/** A reading column stays legible; "full width" lifts this cap. */
const COLUMN_WIDTH = 900;

const PAPERS: { id: ReaderPaper; label: string }[] = [
  { id: "theme", label: "Theme" },
  { id: "light", label: "Light" },
  { id: "original", label: "Original" },
];

const LAYOUTS: { id: ReaderLayout; label: string }[] = [
  { id: "width", label: "Fit width" },
  { id: "page", label: "Fit page" },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

interface RenderHandle {
  cancel: () => void;
}

export function PdfReader({
  url,
  title,
  initialPage,
  onClose,
  onSave,
}: {
  url: string;
  title: string;
  initialPage: number;
  onClose: () => void;
  onSave: (page: number, pageCount: number) => void;
}) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(() => Math.max(1, Math.floor(initialPage) || 1));
  const [pageCount, setPageCount] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState(() =>
    url ? "" : "The local reader server is not running."
  );
  const [rendering, setRendering] = useState(false);
  const [prefs, setPrefs] = useState<ReaderPrefs>(readReaderPrefs);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const renderRef = useRef<RenderHandle | null>(null);

  // The latest save target and position, read by the unmount flush. Refs keep
  // the flush off the render path and out of the effect dependencies.
  const saveRef = useRef(onSave);
  const pageRef = useRef(page);
  const countRef = useRef(pageCount);

  const startRef = useRef(Math.max(1, Math.floor(initialPage) || 1));
  // Escape closes the settings popover first, then the reader.
  useEscape(() => {
    if (settingsOpen) setSettingsOpen(false);
    else onClose();
  });

  const changePrefs = (patch: Partial<ReaderPrefs>) => {
    setPrefs((current) => {
      const next = { ...current, ...patch };
      writeReaderPrefs(next);
      return next;
    });
  };

  useEffect(() => {
    saveRef.current = onSave;
  }, [onSave]);

  useEffect(() => {
    pageRef.current = page;
  }, [page]);

  useEffect(() => {
    countRef.current = pageCount;
  }, [pageCount]);

  // One document load per URL. The cleanup destroys the loading task, which
  // also releases the document.
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    const task = getDocument({ url });
    task.promise
      .then((pdf) => {
        if (cancelled) {
          void pdf.destroy();
          return;
        }
        setDoc(pdf);
        setPageCount(pdf.numPages);
        setPage(clamp(startRef.current, 1, pdf.numPages));
      })
      .catch((loadError) => {
        if (!cancelled) setError(messageOf(loadError));
      });
    return () => {
      cancelled = true;
      void task.destroy();
    };
  }, [url]);

  // Flush the position when the reader closes for any reason.
  useEffect(() => {
    return () => {
      if (countRef.current > 0) saveRef.current(pageRef.current, countRef.current);
    };
  }, []);

  // Paint the current page. The fit scale follows the pane (or the reading
  // column when full width is off); zoom is a multiplier on that fit, and the
  // backing store is multiplied by the device pixel ratio so text stays sharp.
  useEffect(() => {
    if (!doc) return;
    let cancelled = false;

    const run = async () => {
      setRendering(true);
      try {
        const pdfPage = await doc.getPage(page);
        if (cancelled) return;
        const canvas = canvasRef.current;
        const wrap = wrapRef.current;
        if (!canvas || !wrap) return;

        const natural = pdfPage.getViewport({ scale: 1 });
        const width = Math.max(280, wrap.clientWidth - 32);
        const available = prefs.fullWidth ? width : Math.min(width, COLUMN_WIDTH);
        const widthFit = available / natural.width;
        const heightFit = Math.max(240, wrap.clientHeight - 32) / natural.height;
        const fit = prefs.layout === "page" ? Math.min(widthFit, heightFit) : widthFit;
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        const viewport = pdfPage.getViewport({ scale: Math.min(3, fit) * zoom * ratio });

        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        canvas.style.width = `${Math.floor(viewport.width / ratio)}px`;
        canvas.style.height = `${Math.floor(viewport.height / ratio)}px`;

        const context = canvas.getContext("2d");
        if (!context) return;

        renderRef.current?.cancel();
        const task = pdfPage.render({ canvasContext: context, viewport });
        renderRef.current = task;
        await task.promise;
      } catch (renderError) {
        const message = messageOf(renderError);
        // A cancelled render is the previous page finishing late, not a fault.
        if (!cancelled && !/cancel/i.test(message)) setError(message);
      } finally {
        if (!cancelled) setRendering(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
      renderRef.current?.cancel();
    };
  }, [doc, page, zoom, prefs.fullWidth, prefs.layout]);

  const go = (next: number) => {
    if (!doc) return;
    const bounded = clamp(Math.floor(next) || 1, 1, doc.numPages);
    if (bounded === page) return;
    setPage(bounded);
    saveRef.current(bounded, doc.numPages);
  };

  const changeZoom = (delta: number) => {
    setZoom((current) => clamp(Number((current + delta).toFixed(2)), MIN_ZOOM, MAX_ZOOM));
  };

  return (
    <section
      className={cn("mb-reader", prefs.fullWidth && "is-wide")}
      aria-label={`${title} reader`}
      data-reader-open="true"
      data-paper={prefs.paper}
      data-layout={prefs.layout}
    >
      <header className="mb-reader-bar">
        <div className="mb-reader-ident">
          <strong>{title}</strong>
          <span>
            {pageCount > 0 ? `Page ${page} of ${pageCount}` : "Loading the PDF…"}
          </span>
        </div>

        <div className="mb-reader-controls">
          <div className="mb-reader-pager" role="group" aria-label="Page controls">
            <button
              type="button"
              className="mb-reader-button"
              data-action="prev-page"
              disabled={page <= 1}
              aria-label="Previous page"
              onClick={() => go(page - 1)}
            >
              ‹
            </button>
            <input
              className="mb-reader-page"
              type="number"
              min={1}
              max={pageCount || 1}
              value={page}
              aria-label="Page number"
              onChange={(event) => go(Number(event.target.value))}
            />
            <button
              type="button"
              className="mb-reader-button"
              data-action="next-page"
              disabled={pageCount === 0 || page >= pageCount}
              aria-label="Next page"
              onClick={() => go(page + 1)}
            >
              ›
            </button>
          </div>

          <div className="mb-reader-pager" role="group" aria-label="Zoom controls">
            <button
              type="button"
              className="mb-reader-button"
              data-action="zoom-out"
              disabled={zoom <= MIN_ZOOM}
              aria-label="Zoom out"
              onClick={() => changeZoom(-ZOOM_STEP)}
            >
              −
            </button>
            <button
              type="button"
              className="mb-reader-zoom"
              data-action="zoom-reset"
              title="Reset zoom"
              aria-label={`Zoom ${Math.round(zoom * 100)} percent; reset`}
              onClick={() => setZoom(1)}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className="mb-reader-button"
              data-action="zoom-in"
              disabled={zoom >= MAX_ZOOM}
              aria-label="Zoom in"
              onClick={() => changeZoom(ZOOM_STEP)}
            >
              +
            </button>
          </div>

          <div className="mb-reader-settings-wrap">
            <button
              type="button"
              className={cn("mb-reader-settings-btn", settingsOpen && "is-active")}
              data-action="reader-settings"
              aria-haspopup="dialog"
              aria-expanded={settingsOpen}
              aria-label="Reader settings"
              title="Reader settings"
              onClick={() => setSettingsOpen((current) => !current)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </button>
            {settingsOpen ? (
              <div className="mb-reader-settings" role="dialog" aria-label="Reader settings">
                <header className="mb-reader-settings-head">
                  <div>
                    <p className="mb-kicker">Reader</p>
                    <h2>Display settings</h2>
                  </div>
                  <button
                    type="button"
                    className="mb-reader-button"
                    aria-label="Close reader settings"
                    onClick={() => setSettingsOpen(false)}
                  >
                    ×
                  </button>
                </header>

                <div className="mb-reader-setting">
                  <span className="mb-reader-setting-label">Width</span>
                  <label className="mb-reader-check">
                    <input
                      type="checkbox"
                      checked={prefs.fullWidth}
                      onChange={(event) => changePrefs({ fullWidth: event.target.checked })}
                    />{" "}
                    Use the full column
                  </label>
                </div>

                <div className="mb-reader-setting" role="group" aria-label="Page fit">
                  <span className="mb-reader-setting-label">Page fit</span>
                  <div className="mb-reader-choice">
                    {LAYOUTS.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        className={cn(prefs.layout === option.id && "is-active")}
                        aria-pressed={prefs.layout === option.id}
                        onClick={() => changePrefs({ layout: option.id })}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mb-reader-setting" role="group" aria-label="Paper grade">
                  <span className="mb-reader-setting-label">Paper</span>
                  <div className="mb-reader-choice">
                    {PAPERS.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        className={cn(prefs.paper === option.id && "is-active")}
                        aria-pressed={prefs.paper === option.id}
                        onClick={() => changePrefs({ paper: option.id })}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <p className="mb-reader-setting-note">
                  Theme follows the active skin. Light keeps the paper bright on a dark skin.
                  Original shows the PDF's own colours. These choices are remembered for the next
                  book.
                </p>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            className="mb-reader-close"
            data-action="close-reader"
            aria-label="Close reader"
            onClick={onClose}
          >
            ×
          </button>
        </div>
      </header>

      <div className="mb-reader-scroll" ref={wrapRef}>
        {error ? (
          <div className="mb-reader-error" role="alert">
            <strong>Could not open this PDF</strong>
            <span>{error}</span>
            <button type="button" className="mb-reader-button" onClick={onClose}>
              Close
            </button>
          </div>
        ) : (
          <>
            <canvas
              ref={canvasRef}
              className="mb-reader-canvas"
              aria-label={`Page ${page} of ${title}`}
            />
            {rendering ? (
              <span className="mb-reader-busy" role="status">
                Rendering…
              </span>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
