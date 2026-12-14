import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentProxy,
  type PDFPageProxy,
  type RenderTask,
} from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useEscape } from "../../hooks/useEscape";
import { cn } from "../../lib/cn";
import { messageOf } from "../../lib/format";
import type { ReaderLayout, ReaderPaper, ReaderPrefs } from "../../lib/readerPrefs";

/**
 * The in-app PDF reader, inline in a book's detail page.
 *
 * PDF.js paints pages into canvases. The reader is a section of the detail page
 * rather than a modal: opening it lays the PDF and the book's tiles side by
 * side, and the toolbar turns pages, jumps to a page, zooms and folds the pane
 * away.
 *
 * Page fit is one page at a time — by the pane's width or the whole page — or
 * the long strip, which stacks every page in one scroll and renders only the
 * sheets near the viewport. Arrow keys turn pages in both modes. The pane is
 * sized to one page, so a sheet is never cut by an arbitrary fraction of the
 * window; only Fit page caps it to the window so the whole sheet stays visible.
 *
 * The settings are an inline strip under the toolbar, not a popover: the strip
 * is in flow, so the PDF pane can never paint over it. It carries the page fit,
 * the paper grade (the skin's grade, light, or the PDF's original colours) and
 * the widen choice, which hands the detail rail's room to the PDF. Those
 * preferences persist across books (see `lib/readerPrefs`).
 *
 * Hiding the reader folds it into a slim strip that keeps the document and the
 * scroll position alive, so restoring it lands on the same page.
 *
 * Progress is written when the page changes and once more when the reader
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
/** How many sheets around the current one keep a painted canvas. */
const KEEP_RADIUS = 6;

const PAPERS: { id: ReaderPaper; label: string }[] = [
  { id: "theme", label: "Theme" },
  { id: "dark", label: "Dark" },
  { id: "original", label: "Original" },
];

const LAYOUTS: { id: ReaderLayout; label: string }[] = [
  { id: "width", label: "Fit width" },
  { id: "page", label: "Fit page" },
  { id: "strip", label: "Long strip" },
];

/** Longest edge in CSS pixels; PDF.js clamps its own scale, we clamp ours. */
const MAX_RENDER_SCALE = 3;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Display geometry for one page: a viewport at scale 1 tells the aspect. */
function aspectOf(page: PDFPageProxy): number {
  const viewport = page.getViewport({ scale: 1 });
  return viewport.height / viewport.width;
}

/**
 * One sheet of the long strip.
 *
 * The sheet reserves the page's height from the document's aspect ratio and
 * paints only while it is near the viewport. A sheet far from the current page
 * releases its backing store, so a 400-page book does not hold 400 canvases.
 */
function StripSheet({
  doc,
  pageNumber,
  available,
  zoom,
  aspect,
  current,
  root,
  onError,
}: {
  doc: PDFDocumentProxy;
  pageNumber: number;
  available: number;
  zoom: number;
  aspect: number;
  current: number;
  root: RefObject<HTMLDivElement | null>;
  onError: (message: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === "undefined");

  // The scroll pane is the observer root, so "near" means near the visible
  // part of the strip rather than near any scroll container.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => setNear(entries.some((entry) => entry.isIntersecting)),
      { root: root.current, rootMargin: "1200px 0px" }
    );
    observer.observe(host);
    return () => observer.disconnect();
  }, [root]);

  const keep = Math.abs(pageNumber - current) <= KEEP_RADIUS;

  useEffect(() => {
    if (!near || !keep || available <= 0) return;
    let cancelled = false;
    let task: RenderTask | null = null;

    const paint = async () => {
      const pdfPage = await doc.getPage(pageNumber);
      if (cancelled) return;
      const canvas = canvasRef.current;
      if (!canvas) return;

      const natural = pdfPage.getViewport({ scale: 1 });
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const scale = Math.min(MAX_RENDER_SCALE, available / natural.width) * zoom;
      const viewport = pdfPage.getViewport({ scale: scale * ratio });

      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      canvas.style.width = `${Math.floor(viewport.width / ratio)}px`;
      canvas.style.height = `${Math.floor(viewport.height / ratio)}px`;

      const context = canvas.getContext("2d");
      if (!context) return;
      const renderTask = pdfPage.render({ canvasContext: context, viewport });
      task = renderTask;
      await task.promise;
      if (!cancelled) canvas.dataset.painted = "true";
    };

    void paint().catch((renderError) => {
      const message = messageOf(renderError);
      if (!cancelled && !/cancel/i.test(message)) onError(message);
    });

    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, pageNumber, available, zoom, near, keep, onError]);

  // Let far-away sheets go: a page that comes back is repainted by the effect
  // above when `keep` turns true again.
  useEffect(() => {
    if (keep) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    delete canvas.dataset.painted;
    canvas.width = 0;
    canvas.height = 0;
    canvas.style.width = "0px";
    canvas.style.height = "0px";
  }, [keep]);

  const height = Math.round(Math.max(120, available * aspect * zoom));

  return (
    <div
      className="mb-reader-sheet"
      ref={hostRef}
      data-sheet={pageNumber}
      style={{ minHeight: `${height}px` }}
    >
      <canvas
        ref={canvasRef}
        className="mb-reader-canvas mb-reader-sheet-canvas"
        aria-label={`Page ${pageNumber}`}
      />
      <span className="mb-reader-sheet-no" aria-hidden="true">
        {pageNumber}
      </span>
    </div>
  );
}

export function PdfReader({
  url,
  title,
  initialPage,
  prefs,
  onPrefsChange,
  hidden,
  onHiddenChange,
  onClose,
  onSave,
}: {
  url: string;
  title: string;
  initialPage: number;
  prefs: ReaderPrefs;
  onPrefsChange: (patch: Partial<ReaderPrefs>) => void;
  hidden: boolean;
  onHiddenChange: (hidden: boolean) => void;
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [available, setAvailable] = useState(0);
  const [aspect, setAspect] = useState(1.414);
  const [viewportRoom, setViewportRoom] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const renderRef = useRef<RenderTask | null>(null);

  // The latest save target and position, read by the save effect and the
  // unmount flush. Refs keep the flush off the render path and out of the
  // effect dependencies.
  const saveRef = useRef(onSave);
  const pageRef = useRef(page);
  const countRef = useRef(pageCount);

  const startRef = useRef(Math.max(1, Math.floor(initialPage) || 1));
  // Escape closes the settings strip first, then the reader.
  useEscape(() => {
    if (settingsOpen) setSettingsOpen(false);
    else onClose();
  });

  const changePrefs = (patch: Partial<ReaderPrefs>) => onPrefsChange(patch);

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

  // The first page's shape reserves every strip sheet before it paints, so the
  // scroll height does not jump as pages arrive.
  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    doc
      .getPage(1)
      .then((first) => {
        if (!cancelled) setAspect(aspectOf(first));
      })
      .catch(() => {
        // The render path reports a real failure; the estimate stays.
      });
    return () => {
      cancelled = true;
    };
  }, [doc]);

  // Flush the position when the reader closes for any reason.
  useEffect(() => {
    return () => {
      if (countRef.current > 0) saveRef.current(pageRef.current, countRef.current);
    };
  }, []);

  // Write a turn as it happens: the toolbar, the keyboard and the strip's
  // scroll all end here.
  useEffect(() => {
    if (!doc || pageCount === 0) return;
    saveRef.current(page, pageCount);
  }, [doc, page, pageCount]);

  // Measure the pane; the single page fits it and every strip sheet width
  // follows it.
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const measure = () => {
      // A hidden pane reports zero; keep the last width until it returns.
      if (wrap.clientWidth === 0) return;
      setAvailable(Math.max(280, wrap.clientWidth - 32));
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [doc, prefs.layout]);

  // How tall the pane may grow before the window runs out: the sticky app bar,
  // the reader toolbar and the page's own breathing room come off the top.
  useEffect(() => {
    const measure = () => setViewportRoom(Math.max(360, window.innerHeight - 180));
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const failStrip = useCallback((message: string) => setError(message), []);

  // Paint the single page. The fit scale follows the pane (or the reading
  // column when full width is off); zoom is a multiplier on that fit, and the
  // backing store is multiplied by the device pixel ratio so text stays sharp.
  useEffect(() => {
    if (!doc || prefs.layout === "strip") return;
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
        const width = Math.max(280, available);
        const fitWidth = prefs.fullWidth ? width : Math.min(width, COLUMN_WIDTH);
        const widthFit = fitWidth / natural.width;
        const heightFit = Math.max(240, wrap.clientHeight - 32) / natural.height;
        const fit = prefs.layout === "page" ? Math.min(widthFit, heightFit) : widthFit;
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        const viewport = pdfPage.getViewport({
          scale: Math.min(MAX_RENDER_SCALE, fit) * zoom * ratio,
        });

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
  }, [doc, page, zoom, prefs.fullWidth, prefs.layout, available]);

  /** Put a strip sheet at the top of the pane. */
  const revealSheet = useCallback((target: number) => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const sheet = wrap.querySelector<HTMLElement>(`[data-sheet="${target}"]`);
    if (!sheet) return;
    const delta = sheet.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
    wrap.scrollTop = Math.max(0, wrap.scrollTop + delta - 8);
  }, []);

  const go = useCallback(
    (next: number) => {
      if (!doc) return;
      const bounded = clamp(Math.floor(next) || 1, 1, doc.numPages);
      if (bounded === pageRef.current) return;
      setPage(bounded);
      if (prefs.layout === "strip") revealSheet(bounded);
    },
    [doc, prefs.layout, revealSheet]
  );

  // The strip's scroll is the page turn: the sheet under the reading line is
  // the page the toolbar and the saved progress report.
  useEffect(() => {
    if (!doc || prefs.layout !== "strip") return;
    const wrap = wrapRef.current;
    if (!wrap) return;

    const sync = () => {
      // A hidden pane has no measurable geometry; do not let zeroed rects
      // (jsdom, or a display:none reader) move the page to the last sheet.
      if (wrap.clientHeight === 0) return;
      const sheets = wrap.querySelectorAll<HTMLElement>("[data-sheet]");
      if (sheets.length === 0) return;
      const anchor = wrap.getBoundingClientRect().top + wrap.clientHeight * 0.3;
      let seen = 1;
      for (const sheet of sheets) {
        if (sheet.getBoundingClientRect().top <= anchor) {
          seen = Number(sheet.dataset.sheet) || seen;
        } else {
          break;
        }
      }
      setPage((current) => (current === seen ? current : seen));
    };

    wrap.addEventListener("scroll", sync, { passive: true });
    const frame = window.requestAnimationFrame(sync);
    return () => {
      window.cancelAnimationFrame(frame);
      wrap.removeEventListener("scroll", sync);
    };
  }, [doc, prefs.layout, pageCount]);

  // Entering the strip, or coming back from the hidden strip, lands on the page
  // the reader already had instead of the top of the document.
  useEffect(() => {
    if (!doc || prefs.layout !== "strip" || hidden) return;
    const frame = window.requestAnimationFrame(() => revealSheet(pageRef.current));
    return () => window.cancelAnimationFrame(frame);
  }, [doc, prefs.layout, hidden, revealSheet]);

  // Arrow keys turn pages. The page field keeps its own arrow behaviour, and a
  // hidden reader takes no keys at all. Registered in a layout effect: the
  // listener carries the turn function, so a key pressed in the same commit
  // that loads the document must not reach the previous, document-less copy.
  useLayoutEffect(() => {
    if (hidden) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey)
        return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        if (target.isContentEditable) return;
      }
      const step =
        event.key === "ArrowRight" ||
        event.key === "ArrowDown" ||
        event.key === "PageDown"
          ? 1
          : event.key === "ArrowLeft" || event.key === "ArrowUp" || event.key === "PageUp"
            ? -1
            : 0;
      if (step === 0) return;
      event.preventDefault();
      go(pageRef.current + step);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hidden, go]);

  const changeZoom = (delta: number) => {
    setZoom((current) => clamp(Number((current + delta).toFixed(2)), MIN_ZOOM, MAX_ZOOM));
  };

  // The pane is exactly one page tall: the fit width (or the reading column)
  // decides the page box, and zoom scales it. Fit page is the exception: it
  // caps the pane to the window so the whole sheet stays on screen.
  const fitWidth = Math.max(280, prefs.fullWidth ? available : Math.min(available, COLUMN_WIDTH));
  const pageHeight = Math.round(fitWidth * aspect * zoom);
  const viewCap = viewportRoom || pageHeight;
  const paneHeight = prefs.layout === "page" ? Math.min(pageHeight, viewCap) : pageHeight;

  return (
    <section
      className={cn("mb-reader", prefs.fullWidth && "is-wide", hidden && "is-hidden")}
      aria-label={`${title} reader`}
      data-reader-open="true"
      data-paper={prefs.paper}
      data-layout={prefs.layout}
      data-collapsed={hidden ? "true" : "false"}
    >
      {hidden ? (
        <div className="mb-reader-mini">
          <span className="mb-reader-mini-label">Reading</span>
          <strong className="mb-reader-mini-title">{title}</strong>
          <span className="mb-reader-mini-page">
            {pageCount > 0 ? `Page ${page} of ${pageCount}` : "Loading the PDF…"}
          </span>
          <button
            type="button"
            className="mb-reader-restore"
            data-action="reader-restore"
            onClick={() => onHiddenChange(false)}
          >
            Show PDF
          </button>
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
      ) : null}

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
              title="Previous page (←)"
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
              title="Next page (→)"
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

          <button
            type="button"
            className={cn("mb-reader-tool", prefs.fullWidth && "is-active")}
            data-action="reader-widen"
            aria-pressed={prefs.fullWidth}
            aria-label={prefs.fullWidth ? "Show the detail rail" : "Widen the PDF view"}
            title={
              prefs.fullWidth
                ? "Bring back the detail rail"
                : "Widen the PDF and hide the detail rail"
            }
            onClick={() => changePrefs({ fullWidth: !prefs.fullWidth })}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4 9V4h5M20 15v5h-5M20 9V4h-5M4 15v5h5" />
            </svg>
          </button>

          <button
            type="button"
            className={cn("mb-reader-tool", settingsOpen && "is-active")}
            data-action="reader-settings"
            aria-expanded={settingsOpen}
            aria-label="Reader settings"
            title="Reader settings"
            onClick={() => setSettingsOpen((current) => !current)}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>

          <button
            type="button"
            className="mb-reader-tool"
            data-action="reader-hide"
            aria-label="Hide the PDF view"
            title="Hide the PDF view, keeping the page"
            onClick={() => {
              setSettingsOpen(false);
              onHiddenChange(true);
            }}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>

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

      {/* In flow under the toolbar: the pane below can never cover it. */}
      {settingsOpen && !hidden ? (
        <div className="mb-reader-settings" role="group" aria-label="Reader settings">
          <div className="mb-reader-setting" role="group" aria-label="Page fit">
            <span className="mb-reader-setting-label">Page fit</span>
            <div className="mb-reader-choice">
              {LAYOUTS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  data-fit={option.id}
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
                  data-paper-option={option.id}
                  className={cn(prefs.paper === option.id && "is-active")}
                  aria-pressed={prefs.paper === option.id}
                  onClick={() => changePrefs({ paper: option.id })}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <label className="mb-reader-check">
            <input
              type="checkbox"
              data-action="reader-full-width"
              checked={prefs.fullWidth}
              onChange={(event) => changePrefs({ fullWidth: event.target.checked })}
            />{" "}
            Widen the PDF
          </label>

          <p className="mb-reader-setting-note">
            Long strip stacks every page in one scroll. Arrow keys turn pages. Theme
            follows the active skin, Dark inverts the sheet for night reading, and Original
            shows the PDF&apos;s own colours. These choices are remembered for the next book.
          </p>
        </div>
      ) : null}

      <div
        className="mb-reader-scroll"
        ref={wrapRef}
        style={available > 0 ? { height: paneHeight + 32 } : undefined}
      >
        {error ? (
          <div className="mb-reader-error" role="alert">
            <strong>Could not open this PDF</strong>
            <span>{error}</span>
            <button type="button" className="mb-reader-button" onClick={onClose}>
              Close
            </button>
          </div>
        ) : prefs.layout === "strip" && doc ? (
          <div className="mb-reader-strip" data-current={page}>
            {Array.from({ length: pageCount }, (_, index) => (
              <StripSheet
                key={index + 1}
                doc={doc}
                pageNumber={index + 1}
                available={available}
                zoom={zoom}
                aspect={aspect}
                current={page}
                root={wrapRef}
                onError={failStrip}
              />
            ))}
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
