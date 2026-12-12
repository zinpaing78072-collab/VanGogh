import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PdfReader } from "./PdfReader";
import type { ReaderPrefs } from "../../lib/readerPrefs";

const pdf = vi.hoisted(() => {
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({
      width: 600 * scale,
      height: 840 * scale,
    }),
    render: () => ({ promise: Promise.resolve(), cancel: () => undefined }),
  };
  const doc = {
    numPages: 3,
    getPage: () => Promise.resolve(page),
    destroy: () => Promise.resolve(),
  };
  return {
    doc,
    GlobalWorkerOptions: { workerSrc: "" },
    getDocument: () => ({
      promise: Promise.resolve(doc),
      destroy: () => Promise.resolve(),
    }),
  };
});

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: pdf.GlobalWorkerOptions,
  getDocument: pdf.getDocument,
}));

vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "worker.js" }));

const PREFS: ReaderPrefs = { fullWidth: false, paper: "theme", layout: "strip" };

function renderReader(overrides: {
  prefs?: ReaderPrefs;
  hidden?: boolean;
  initialPage?: number;
}) {
  const onPrefsChange = vi.fn();
  const onHiddenChange = vi.fn();
  const onClose = vi.fn();
  const onSave = vi.fn();
  const view = render(
    <PdfReader
      url="/book.pdf"
      title="Lab book"
      initialPage={overrides.initialPage ?? 2}
      prefs={overrides.prefs ?? PREFS}
      onPrefsChange={onPrefsChange}
      hidden={overrides.hidden ?? false}
      onHiddenChange={onHiddenChange}
      onClose={onClose}
      onSave={onSave}
    />
  );
  return { ...view, onPrefsChange, onHiddenChange, onClose, onSave };
}

describe("PdfReader", () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    // jsdom has neither a canvas backend nor layout: the reader must still
    // mount every sheet from the page count alone.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
  });

  it("stacks every page as a sheet in the long strip", async () => {
    const { container } = renderReader({});
    await waitFor(() => {
      expect(container.querySelectorAll(".mb-reader-sheet")).toHaveLength(3);
    });
    expect(screen.getByText("Page 2 of 3")).toBeTruthy();
  });

  it("keeps the settings in flow instead of a popover", async () => {
    const { container, onPrefsChange } = renderReader({});
    fireEvent.click(screen.getByLabelText("Reader settings"));
    const strip = container.querySelector(".mb-reader-settings");
    expect(strip).toBeTruthy();
    expect(strip?.parentElement?.className).toContain("mb-reader");

    fireEvent.click(screen.getByRole("button", { name: "Fit width" }));
    expect(onPrefsChange).toHaveBeenCalledWith({ layout: "width" });
  });

  it("turns pages with the arrow keys and saves the turn", async () => {
    const { onSave } = renderReader({});
    await screen.findByText("Page 2 of 3");

    fireEvent.keyDown(window, { key: "ArrowRight" });
    await screen.findByText("Page 3 of 3");
    expect(onSave).toHaveBeenLastCalledWith(3, 3);

    fireEvent.keyDown(window, { key: "ArrowDown" });
    await screen.findByText("Page 3 of 3");

    fireEvent.keyDown(window, { key: "ArrowLeft" });
    await screen.findByText("Page 2 of 3");
    expect(onSave).toHaveBeenLastCalledWith(2, 3);
  });

  it("does not turn pages while the page field has focus", async () => {
    const { container } = renderReader({});
    await screen.findByText("Page 2 of 3");

    fireEvent.keyDown(screen.getByLabelText("Page number"), { key: "ArrowRight" });
    expect(container.querySelector(".mb-reader-ident span")?.textContent).toBe(
      "Page 2 of 3"
    );
  });

  it("folds into a slim strip that restores the reader", async () => {
    const { container, onHiddenChange } = renderReader({ hidden: true });
    expect(container.querySelector(".mb-reader")?.className).toContain("is-hidden");
    expect(container.querySelector(".mb-reader-mini")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Show PDF" }));
    expect(onHiddenChange).toHaveBeenCalledWith(false);
  });

  it("reports the widen choice from the toolbar", async () => {
    const { container, onPrefsChange } = renderReader({});
    expect(container.querySelector(".mb-reader")?.className).not.toContain("is-wide");

    fireEvent.click(screen.getByLabelText("Widen the PDF view"));
    expect(onPrefsChange).toHaveBeenCalledWith({ fullWidth: true });
  });
});
