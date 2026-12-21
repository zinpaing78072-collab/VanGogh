import { describe, expect, it } from "vitest";
import type { SavedSearch } from "../app/types";
import { filterSavedSearches, mergeSavedSearchRun } from "./savedSearch";

function saved(overrides: Partial<SavedSearch> = {}): SavedSearch {
  return {
    id: "s1",
    name: "Christmas movies",
    query: "christmas",
    scope: "movie",
    kind: "search",
    savedAt: "2026-12-10T12:00:00Z",
    shelves: { movie: [] },
    art: {},
    ...overrides,
  };
}

describe("filterSavedSearches", () => {
  const entries = [
    saved({ id: "s1", name: "Christmas movies" }),
    saved({ id: "s2", name: "Rainy neon" }),
    saved({ id: "s3", name: "Late night Christmas" }),
  ];

  it("shows every entry for an empty or whitespace filter", () => {
    expect(filterSavedSearches(entries, "")).toBe(entries);
    expect(filterSavedSearches(entries, "   ")).toBe(entries);
  });

  it("matches saved search names case-insensitively", () => {
    expect(filterSavedSearches(entries, "  CHRISTMAS ").map((entry) => entry.id)).toEqual([
      "s1",
      "s3",
    ]);
  });

  it("matches saved search names only, never the frozen query", () => {
    const entries = [saved({ name: "Holiday films", query: "christmas" })];

    expect(filterSavedSearches(entries, "christmas")).toEqual([]);
  });

  it("returns no entries when no saved name matches", () => {
    expect(filterSavedSearches(entries, "dune")).toEqual([]);
  });
});

describe("mergeSavedSearchRun", () => {
  const oldCard = { id: 1, title: "Old title", meta: "old meta" };
  const oldArt = "data:image/png;base64,OLD";
  const freshExisting = { id: 1, title: "New title", meta: "new meta" };
  const freshNew = { id: 2, title: "Brand new", meta: "fresh meta" };
  const freshArt = "data:image/png;base64,FRESH";

  it("keeps saved cards and artwork frozen and prepends only new cards", () => {
    const entry = saved({
      shelves: { movie: [oldCard] },
      art: { "movie:1": oldArt },
    });

    const merged = mergeSavedSearchRun(
      entry,
      ["movie"],
      [[freshExisting, freshNew, { ...freshNew }]],
      {
        "movie:1": "data:image/png;base64,REPLACEMENT",
        "movie:2": freshArt,
      }
    );

    const movie = merged.shelves.movie ?? [];
    expect(merged.added).toBe(1);
    expect(movie).toHaveLength(2);
    expect(movie[0]).toEqual(freshNew);
    expect(movie[1]).toBe(oldCard);
    expect(merged.art).toEqual({
      "movie:1": oldArt,
      "movie:2": freshArt,
    });
  });

  it("keeps saved cards missing from the fresh response and their artwork", () => {
    const kept = { id: 3, title: "Still saved" };
    const entry = saved({
      shelves: { movie: [oldCard, kept] },
      art: { "movie:1": oldArt, "movie:3": "data:image/png;base64,KEPT" },
    });

    const merged = mergeSavedSearchRun(entry, ["movie"], [[]], {});

    expect(merged.added).toBe(0);
    expect(merged.shelves.movie).toEqual([oldCard, kept]);
    expect(merged.art).toEqual(entry.art);
    expect(merged.art).not.toBe(entry.art);
  });
});
