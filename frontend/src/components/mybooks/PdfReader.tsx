import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useEscape } from "../../hooks/useEscape";
import { messageOf } from "../../lib/format";

/**
 * The in-app PDF reader.
 *
 * PDF.js paints the current page into a canvas on the left; the bar turns
 * pages, jumps to a page and zooms. The canvas carries the theme's page filter
 * (a CSS variable in mybooks.css), so white paper sits inside a dark skin
 * instead of glaring out of it.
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

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const renderRef = useRef<RenderHandle | null>(null);

  // The latest save target and position, read by the unmount flush. Refs keep
  // the flush off the render path and out of the effect dependencies.
  const saveRef = useRef(onSave);
  const pageRef = useRef(page);
  const countRef = useRef(pageCount);

  const startRef = useRef(Math.max(1, Math.floor(initialPage) || 1));
  useEscape(onClose);

  useEffect(() => {
    saveRef.current = onSave;
  }, [onSave]);

  useEffect(() => {
    pageRef.current = page;
  }, [page]);

  useEffect(() => {
    countRef.current = pageCount;
  }, [pageCount]);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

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

  // Paint the current page. The scale fits the page to the pane; zoom is a
  // multiplier on that fit, and the backing store is multiplied by the device
  // pixel ratio so text stays sharp.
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
        const available = Math.max(280, wrap.clientWidth - 24);
        const fit = Math.min(2.2, available / natural.width);
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        const viewport = pdfPage.getViewport({ scale: fit * zoom * ratio });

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
  }, [doc, page, zoom]);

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

  return createPortal(
    <div
      className="mb-reader"
      role="dialog"
      aria-modal="true"
      aria-label={`${title} reader`}
      data-lightbox-open="true"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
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

          <button
            ref={closeRef}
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
    </div>,
    document.body
  );
}
