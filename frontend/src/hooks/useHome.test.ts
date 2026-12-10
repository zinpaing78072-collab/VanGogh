import { beforeEach, describe, expect, it } from "vitest";
import { resetStore, setState } from "../app/store";
import type { DomainKey, HomeRowState } from "../app/types";
import { rowArtMissing } from "./useHome";

const MOVIE = { id: 27205, title: "Inception", posterUrl: "posters/inception.jpg" };
const BOOK = { workKey: "OL1W", title: "Dune", coverUrl: "covers/dune.jpg" };
const NO_ART_URL = { id: 278, title: "Bare", posterUrl: "" };

function row(status: HomeRowState["status"], items: unknown[]): HomeRowState {
  return { status, items, error: null, stale: false };
}

function setRow(
  form: DomainKey,
  state: HomeRowState,
  art: Record<string, string> = {}
): void {
  setState((current) => ({
    ...current,
    home: { ...current.home, rows: { ...current.home.rows, [form]: state }, art },
  }));
}

beforeEach(() => resetStore());

describe("rowArtMissing", () => {
  it("is true for a shown card with a poster URL but no artwork", () => {
    setRow("movie", row("ready", [MOVIE]));

    expect(rowArtMissing("movie")).toBe(true);
  });

  it("is false once the poster event filled the card", () => {
    setRow("movie", row("ready", [MOVIE]), { "movie:27205": "data:image/jpeg;base64,x" });

    expect(rowArtMissing("movie")).toBe(false);
  });

  it("keys a book by workKey and reads its coverUrl", () => {
    setRow("book", row("ready", [BOOK]), { "book:OL1W": "data:image/jpeg;base64,x" });

    expect(rowArtMissing("book")).toBe(false);

    setRow("book", row("ready", [BOOK]));
    expect(rowArtMissing("book")).toBe(true);
  });

  it("ignores a card whose source has no artwork URL: nothing to retry", () => {
    setRow("movie", row("ready", [NO_ART_URL]));

    expect(rowArtMissing("movie")).toBe(false);
  });

  it("stays false while the row is still loading", () => {
    setRow("movie", row("loading", [MOVIE]));

    expect(rowArtMissing("movie")).toBe(false);
  });
});
