import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getState, resetStore, setState } from "../../app/store";
import { setCollectionFilter } from "../../app/actions";
import type { Collection, LibraryItem } from "../../app/types";
import { FavoritesView } from "./FavoritesView";

vi.mock("../../hooks/useLibrary", () => ({
  useLibraryArt: vi.fn(),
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

function shelf(
  id: number,
  name: string,
  accent: Collection["accent"],
  blurb: string
): Collection {
  return { id, name, accent, blurb, memberIds: [] };
}

const SHELVES = [
  shelf(1, "Neon Noir", "pink", "Rain, chrome and bad decisions."),
  shelf(2, "Late-Night Reads", "violet", "One more chapter, then sleep."),
];

const ITEMS = [
  item({
    id: "27205",
    form: "movie",
    title: "Inception",
    favorite: true,
    collectionIds: [1],
  }),
  item({
    id: "5049949",
    form: "music",
    title: "Blinding Lights",
    favorite: false,
    collectionIds: [2],
  }),
  item({
    id: "OL893414W",
    form: "book",
    title: "Dune",
    favorite: true,
    collectionIds: [],
  }),
  item({
    id: "680",
    form: "movie",
    title: "Pulp Fiction",
    favorite: false,
    collectionIds: [],
  }),
  item({
    id: "999",
    form: "movie",
    title: "Stale Shelf",
    favorite: true,
    collectionIds: [99],
  }),
];

function seedLibrary(items: LibraryItem[], collections: Collection[]) {
  setState((state) => ({
    ...state,
    view: "favorites",
    library: { ...state.library, status: "ready", items, collections },
  }));
}

beforeEach(() => {
  resetStore();
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("FavoritesView", () => {
  it("shows only filed rows in lanes and excludes unfiled starred rows from All", () => {
    seedLibrary(ITEMS, SHELVES);
    const { container } = render(<FavoritesView hidden={false} />);

    expect(container.querySelectorAll("#favoritesLanes [data-lane]")).toHaveLength(2);
    expect(container.querySelector('[data-lane="unfiled"]')).toBeNull();
    expect(container.querySelector('[data-jump="unfiled"]')).toBeNull();
    expect(screen.queryByText(/unfiled/i)).toBeNull();

    const index = container.querySelector("#favoritesIndex")!;
    expect(index.querySelector('[data-jump="all"] .fav-n')?.textContent).toBe("2");
    expect(index.querySelector('[data-jump="1"]')?.textContent).toContain("Neon Noir");
    expect(index.querySelector('[data-jump="2"]')?.textContent).toContain("Late-Night Reads");
    expect(container.querySelectorAll("#favoritesLanes .fav-card")).toHaveLength(2);

    expect(container.querySelector('[data-id="movie:27205"]')).not.toBeNull();
    expect(container.querySelector('[data-id="music:5049949"]')).not.toBeNull();
    expect(container.querySelector('[data-id="book:OL893414W"]')).toBeNull();
    expect(container.querySelector('[data-id="movie:680"]')).toBeNull();
    expect(container.querySelector('[data-id="movie:999"]')).toBeNull();
  });

  it("shows the empty state with both buttons when there are no collections", () => {
    seedLibrary(
      [
        item({ id: "OL893414W", form: "book", title: "Dune", favorite: true }),
        item({ id: "680", form: "movie", title: "Pulp Fiction", favorite: false }),
      ],
      []
    );
    const { container } = render(<FavoritesView hidden={false} />);

    const empty = container.querySelector("#favoritesEmpty");
    expect(empty).not.toBeNull();
    expect(empty!.textContent).toContain("No collections yet");
    expect(container.querySelector("#favoritesIndex")).toBeNull();
    expect(container.querySelector("#favoritesLanes")).toBeNull();
    expect(screen.queryByText("Dune")).toBeNull();
    expect(screen.queryByText(/unfiled/i)).toBeNull();
    expect(screen.getByRole("button", { name: /new collection/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /go to my saved/i })).toBeTruthy();
  });

  it("opens a new collection draft from the empty state", async () => {
    seedLibrary([], []);
    render(<FavoritesView hidden={false} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /new collection/i }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const state = getState();
    expect(state.view).toBe("collection");
    expect(state.collectionId).toBeNull();
    expect(state.collectionReturn).toBe("favorites");
  });

  it("goes to My Saved from the empty state", () => {
    seedLibrary([], []);
    render(<FavoritesView hidden={false} />);

    fireEvent.click(screen.getByRole("button", { name: /go to my saved/i }));

    const state = getState();
    expect(state.view).toBe("lists");
    expect(state.library.favoritesOnly).toBe(false);
  });

  it("filters collections by name and shows the no-match state", () => {
    seedLibrary(ITEMS, SHELVES);
    const { container } = render(<FavoritesView hidden={false} />);

    act(() => setCollectionFilter("  reads  "));
    expect(container.querySelectorAll("#favoritesLanes [data-lane]")).toHaveLength(1);
    expect(container.querySelector('[data-lane="2"]')).not.toBeNull();
    expect(container.querySelector('[data-lane="1"]')).toBeNull();
    expect(container.querySelector("#favoritesIndex")?.textContent).not.toContain("Neon Noir");
    expect(container.querySelector("#favoritesIndex")?.textContent).toContain(
      "Late-Night Reads"
    );

    act(() => setCollectionFilter("zzz"));
    const empty = container.querySelector("#favoritesEmpty");
    expect(empty?.textContent).toContain("No collections match.");
    expect(container.querySelector("#favoritesLanes")).toBeNull();
    expect(container.querySelector("#favoritesIndex")).toBeNull();

    act(() => setCollectionFilter(""));
    expect(container.querySelectorAll("#favoritesLanes [data-lane]")).toHaveLength(2);
    expect(container.querySelector("#favoritesEmpty")).toBeNull();
  });

  it("keeps the no-collections state even when a name filter is set", () => {
    seedLibrary([], []);
    act(() => setCollectionFilter("zzz"));
    const { container } = render(<FavoritesView hidden={false} />);

    const empty = container.querySelector("#favoritesEmpty");
    expect(empty?.textContent).toContain("No collections yet");
    expect(empty?.textContent).not.toContain("No collections match.");
  });

  it("drops a starred row from its lane when unfiled, keeping it in the store", () => {
    seedLibrary(
      [
        item({
          id: "27205",
          form: "movie",
          title: "Inception",
          favorite: true,
          collectionIds: [1],
        }),
      ],
      [SHELVES[0]!]
    );
    const { container } = render(<FavoritesView hidden={false} />);

    expect(container.querySelector('[data-id="movie:27205"]')).not.toBeNull();

    act(() => {
      setState((state) => ({
        ...state,
        library: {
          ...state.library,
          items: state.library.items.map((row) => ({ ...row, collectionIds: [] })),
        },
      }));
    });

    expect(container.querySelector('[data-id="movie:27205"]')).toBeNull();
    expect(container.querySelector("#favoritesIndex [data-jump='all'] .fav-n")?.textContent).toBe(
      "0"
    );
    expect(container.querySelector("#lane-1 .fav-lane-empty")?.textContent).toContain(
      "Nothing filed yet"
    );
    const saved = getState().library.items;
    expect(saved).toHaveLength(1);
    expect(saved[0]!.favorite).toBe(true);
  });
});
