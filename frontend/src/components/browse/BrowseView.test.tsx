import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { failBrowse, failRefresh, finishBrowse, startBrowse } from "../../app/actions";
import { getState, resetStore, setState } from "../../app/store";
import type { Book, Game, Movie } from "../../bridge/types";
import { saveLibraryItem, deleteLibraryItem } from "../../bridge/commands";
import type { LibraryReply } from "../../bridge/types";
import { BrowseView } from "./BrowseView";

vi.mock("../../bridge/commands", () => ({
  deleteLibraryItem: vi.fn(),
  loadLibrary: vi.fn(),
  pollLibraryArt: vi.fn(),
  refreshLibraryArt: vi.fn(),
  saveLibraryItem: vi.fn(),
}));

const MOVIES: Movie[] = [
  {
    id: 603,
    title: "The Matrix",
    year: 1999,
    rating: 8.2,
    genre: "Science Fiction",
    overview: "",
    posterUrl: "",
  },
  {
    id: 27205,
    title: "Inception",
    year: 2010,
    rating: 8.4,
    genre: "Action",
    overview: "",
    posterUrl: "",
  },
];

const GAMES: Game[] = [
  {
    id: 10225,
    game_title: "Minecraft",
    release_date: "2011-11-18",
    ageRating: "E10+ - Everyone 10+",
    genre: "Sandbox",
    overview: "",
    posterUrl: "",
  },
];

const BOOKS: Book[] = [
  {
    workKey: "OL45804W",
    title: "Dune",
    author: "Frank Herbert",
    year: 1965,
    rating: 4.1,
    subjects: "",
    firstSentence: "",
    pages: 412,
    editionCount: 3,
    coverUrl: "",
  },
];

beforeEach(() => {
  resetStore();
  setState((state) => ({ ...state, view: "browse" }));
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  vi.mocked(saveLibraryItem).mockImplementation(async (draft) => ({
    status: "ok",
    error: null,
    collections: [],
    items: [
      {
        id: String(draft.id),
        form: draft.form,
        title: draft.title,
        creator: draft.creator,
        year: draft.year,
        meta: draft.meta,
        rating: draft.rating,
        artUrl: draft.artUrl,
        overview: draft.overview,
        watchlist: !!draft.watchlist,
        favorite: !!draft.favorite,
        status: draft.status ?? "want",
        progress: draft.progress ?? 0,
        note: draft.note ?? "",
        savedAt: "2026-11-29T00:00:00Z",
        collectionIds: draft.collectionIds ?? [],
      },
    ],
  }));
  vi.mocked(deleteLibraryItem).mockResolvedValue({ status: "ok", error: null, collections: [], items: [] });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("BrowseView", () => {
  it("paints one card per item with the domain's card class", () => {
    finishBrowse("movie", MOVIES);
    const { container } = render(<BrowseView hidden={false} />);

    expect(screen.getByText("Trending Movies")).toBeTruthy();
    expect(container.querySelectorAll("#movieGrid .movie-card")).toHaveLength(2);
    expect(screen.getByText("Inception")).toBeTruthy();
  });

  it("shows eight skeletons while the load is in flight", () => {
    startBrowse("movie", "search", "dune");
    const { container } = render(<BrowseView hidden={false} />);

    expect(screen.getByText("Search Results")).toBeTruthy();
    expect(container.querySelectorAll(".skeleton-card")).toHaveLength(8);
  });

  it("shows the error text instead of cards", () => {
    failBrowse("movie", "network down");
    const { container } = render(<BrowseView hidden={false} />);

    expect(screen.getByText("network down")).toBeTruthy();
    expect(container.querySelectorAll(".movie-card")).toHaveLength(0);
  });

  it("keeps the cards under the banner when a refresh fails", () => {
    finishBrowse("movie", MOVIES);
    failRefresh("movie", "refresh failed");
    const { container } = render(<BrowseView hidden={false} />);

    expect(screen.getByText("refresh failed")).toBeTruthy();
    expect(container.querySelectorAll("#movieGrid .movie-card")).toHaveLength(2);
    expect(screen.getByText("Inception")).toBeTruthy();
  });

  it("names the empty state after the form", () => {
    finishBrowse("movie", []);
    render(<BrowseView hidden={false} />);

    expect(screen.getByText("No movies found.")).toBeTruthy();
  });

  it("shows the game's age rating instead of an empty star score", () => {
    setState((state) => ({ ...state, activeDomain: "game" }));
    finishBrowse("game", GAMES);
    const { container } = render(<BrowseView hidden={false} />);

    const meta = container.querySelector("#movieGrid .game-card .card-meta");
    expect(meta?.textContent).toContain("E10+ - Everyone 10+");
    expect(meta?.textContent).not.toContain("★");
  });

  it("renders book cards keyed by workKey", () => {
    setState((state) => ({ ...state, activeDomain: "book" }));
    finishBrowse("book", BOOKS);
    const { container } = render(<BrowseView hidden={false} />);

    const card = container.querySelector("#movieGrid .book-card");
    expect(card?.getAttribute("data-book-id")).toBe("OL45804W");
  });

  it("opens the clicked item's detail and keeps the grid below it", () => {
    finishBrowse("movie", MOVIES);
    const { container } = render(<BrowseView hidden={false} />);

    container.querySelector<HTMLElement>("#movieGrid .movie-card")?.click();

    const state = getState();
    expect(state.view).toBe("detail");
    expect(state.sessions.movie.detail?.item).toMatchObject({ id: 603 });
    expect(state.sessions.movie.browse.items).toHaveLength(2);
  });

  it("saves a grid card from its bookmark without opening the detail", async () => {
    finishBrowse("movie", MOVIES);
    const { container } = render(<BrowseView hidden={false} />);
    const button = container.querySelector<HTMLButtonElement>('[data-card-save="movie:603"]');
    expect(button?.getAttribute("aria-pressed")).toBe("false");

    button?.click();

    expect(saveLibraryItem).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "603",
        form: "movie",
        title: "The Matrix",
        year: 1999,
        meta: "Science Fiction",
        watchlist: true,
        favorite: false,
        status: "want",
      })
    );
    expect(getState().view).toBe("browse");
    await waitFor(() => expect(button?.getAttribute("aria-pressed")).toBe("true"));
  });

  it("stars a grid card as a favorite and adds it to My Lists", async () => {
    finishBrowse("movie", MOVIES);
    const { container } = render(<BrowseView hidden={false} />);
    const button = container.querySelector<HTMLButtonElement>(
      '[data-card-favorite="movie:603"]'
    );

    button?.click();

    expect(saveLibraryItem).toHaveBeenCalledWith(
      expect.objectContaining({ id: "603", favorite: true, watchlist: true })
    );
    await waitFor(() => expect(button?.getAttribute("aria-pressed")).toBe("true"));
  });

  it("lights the bookmark on the click, before the save reply", async () => {
    finishBrowse("movie", MOVIES);
    const pending = deferred<LibraryReply>();
    vi.mocked(saveLibraryItem).mockImplementationOnce(() => pending.promise);

    const { container } = render(<BrowseView hidden={false} />);
    const button = container.querySelector<HTMLButtonElement>('[data-card-save="movie:603"]')!;

    button.click();

    // Optimistic paint: the press is visible while the IPC call is in flight.
    await waitFor(() => expect(button.getAttribute("aria-pressed")).toBe("true"));

    // A second click during the round-trip removes it again instead of
    // re-saving from a stale "not saved" closure.
    button.click();
    await waitFor(() => expect(button.getAttribute("aria-pressed")).toBe("false"));
    expect(deleteLibraryItem).toHaveBeenCalledWith("movie:603");

    // The older save reply must not resurrect the row.
    pending.resolve({ status: "ok", error: null, collections: [], items: [] });
    await waitFor(() => expect(button.getAttribute("aria-pressed")).toBe("false"));
  });

  it("keeps the grid in the DOM when hidden", () => {
    finishBrowse("movie", MOVIES);
    const { container } = render(<BrowseView hidden />);

    expect(container.querySelector("#browseView")?.classList.contains("hidden")).toBe(true);
    expect(container.querySelectorAll("#movieGrid .movie-card")).toHaveLength(2);
  });
});
