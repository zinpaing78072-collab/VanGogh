import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLibraryItemFilter } from "../../app/actions";
import { resetStore, setState } from "../../app/store";
import type { LibraryItem } from "../../app/types";
import { MyListsView } from "./MyListsView";

vi.mock("../../hooks/useLibrary", () => ({
  useLibraryArt: vi.fn(),
  advanceLibraryStatus: vi.fn(),
  removeLibraryEntry: vi.fn(),
  toggleLibraryFavorite: vi.fn(),
}));

function item(
  overrides: Partial<LibraryItem> & Pick<LibraryItem, "id" | "form" | "title">
): LibraryItem {
  return {
    creator: "Creator",
    year: 2020,
    meta: "",
    rating: "",
    artUrl: "",
    overview: "",
    watchlist: true,
    favorite: false,
    status: "want",
    progress: 0,
    note: "",
    savedAt: "2026-11-22T20:00:00Z",
    collectionIds: [],
    ...overrides,
  };
}

const ITEMS = [
  item({ id: "1", form: "movie", title: "Dune", creator: "Denis Villeneuve" }),
  item({ id: "2", form: "movie", title: "Inception", creator: "Christopher Nolan" }),
  item({ id: "3", form: "book", title: "Late-Night Dune", status: "done" }),
];

function seedLibrary(items: LibraryItem[]) {
  setState((state) => ({
    ...state,
    view: "lists",
    library: { ...state.library, status: "ready", items, collections: [] },
  }));
}

beforeEach(() => resetStore());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MyListsView", () => {
  it("filters saved items by title with the applied filter", () => {
    seedLibrary(ITEMS);
    const { container } = render(<MyListsView hidden={false} />);
    expect(container.querySelectorAll("#libraryQueue .lib-qcard")).toHaveLength(3);

    act(() => setLibraryItemFilter("  dUne "));
    expect(container.querySelectorAll("#libraryQueue .lib-qcard")).toHaveLength(2);
    expect(screen.queryByText("Inception")).toBeNull();

    act(() => setLibraryItemFilter("nolan"));
    expect(container.querySelectorAll("#libraryQueue .lib-qcard")).toHaveLength(0);
    expect(screen.getByText("No saved items match.")).toBeTruthy();
  });

  it("combines the title filter with the existing status and form filters", () => {
    seedLibrary(ITEMS);
    const { container } = render(<MyListsView hidden={false} />);

    act(() => setLibraryItemFilter("dune"));
    act(() => {
      setState((state) => ({
        ...state,
        library: { ...state.library, formFilter: "book" },
      }));
    });
    expect(container.querySelectorAll("#libraryQueue .lib-qcard")).toHaveLength(1);
    expect(screen.getByText("Late-Night Dune")).toBeTruthy();

    act(() => {
      setState((state) => ({
        ...state,
        library: { ...state.library, formFilter: "movie", statusFilter: "done" },
      }));
    });
    expect(container.querySelectorAll("#libraryQueue .lib-qcard")).toHaveLength(0);
    expect(screen.getByText("No saved items match.")).toBeTruthy();
  });

  it("keeps the status empty message when no title filter is applied", () => {
    seedLibrary(ITEMS);
    render(<MyListsView hidden={false} />);

    act(() => {
      setState((state) => ({
        ...state,
        library: { ...state.library, statusFilter: "progress" },
      }));
    });
    expect(screen.getByText("Nothing in this status")).toBeTruthy();
    expect(screen.queryByText("No saved items match.")).toBeNull();
  });
});
