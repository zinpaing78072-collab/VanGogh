import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  closeFavorites,
  closeLibrary,
  closeSearches,
  focusCollection,
  openFavorites,
  openLibrary,
  openSearches,
  openSettings,
  resetSearches,
} from "../../app/actions";
import { getState, resetStore, setState } from "../../app/store";
import { Header } from "./Header";

beforeEach(() => resetStore());
afterEach(cleanup);

function parts(container: HTMLElement) {
  return {
    search: !!container.querySelector("#searchInput"),
    searchButton: !!container.querySelector("#searchBtn"),
    ai: !!container.querySelector("#aiToggle"),
    surprise: !!container.querySelector("#surpriseBtn"),
    backdrop: !!container.querySelector("#backdropBtn"),
    profile: !!container.querySelector("#profileBtn"),
  };
}

describe("Header search box", () => {
  it("empties when the sidebar reset drops the stored queries", () => {
    const { container } = render(<Header domain="movie" />);
    const input = container.querySelector<HTMLInputElement>("#searchInput");
    if (!input) throw new Error("no search input");
    // Typed but never submitted: the store query is still empty, so only the
    // reset counter can clear the uncontrolled field.
    input.value = "dune";

    act(() => resetSearches());

    expect(input.value).toBe("");
  });
});

describe("Header by screen", () => {
  it("gives a form the full query row", () => {
    const { container } = render(<Header domain="movie" />);
    expect(parts(container)).toEqual({
      search: true,
      searchButton: true,
      ai: true,
      surprise: true,
      backdrop: true,
      profile: true,
    });
  });

  it("drops AI and Surprise on My Saved", () => {
    act(() => openLibrary());
    const { container } = render(<Header domain="movie" />);
    expect(parts(container)).toMatchObject({
      search: true,
      searchButton: true,
      ai: false,
      surprise: false,
    });
  });

  it("drops AI and Surprise on My Collections", () => {
    act(() => openFavorites());
    const { container } = render(<Header domain="movie" />);
    expect(parts(container)).toMatchObject({
      search: true,
      searchButton: true,
      ai: false,
      surprise: false,
    });
  });

  it("drops AI and Surprise on one collection", () => {
    act(() => focusCollection(1));
    const { container } = render(<Header domain="movie" />);
    expect(parts(container)).toMatchObject({
      search: true,
      searchButton: true,
      ai: false,
      surprise: false,
    });
  });

  it("gives My Searches the same bar as My Saved", () => {
    act(() => openSearches());
    const { container } = render(<Header domain="movie" />);
    expect(parts(container)).toMatchObject({
      search: true,
      searchButton: true,
      ai: false,
      surprise: false,
    });
  });

  it("applies the My Saved title filter on Search and Enter without loading content", () => {
    act(() => openLibrary());
    const { container } = render(<Header domain="movie" />);
    const input = container.querySelector<HTMLInputElement>("#searchInput");
    const button = container.querySelector<HTMLButtonElement>("#searchBtn");
    if (!input || !button) throw new Error("missing search bar");
    input.value = "  dune  ";
    expect(getState().library.itemFilter).toBe("");

    act(() => {
      fireEvent.click(button);
    });
    expect(getState().library.itemFilter).toBe("dune");
    expect(input.value).toBe("dune");
    expect(getState().sessions.movie.browse.query).toBe("");
    expect(getState().sessions.movie.browse.status).toBe("idle");

    input.value = "inception";
    act(() => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(getState().library.itemFilter).toBe("inception");

    input.value = "";
    act(() => {
      fireEvent.click(button);
    });
    expect(getState().library.itemFilter).toBe("");
  });

  it("applies the My Collections name filter without loading content and clears on reopen", () => {
    act(() => openFavorites());
    const { container } = render(<Header domain="movie" />);
    const input = container.querySelector<HTMLInputElement>("#searchInput");
    const button = container.querySelector<HTMLButtonElement>("#searchBtn");
    if (!input || !button) throw new Error("missing search bar");
    input.value = "  reads ";
    act(() => {
      fireEvent.click(button);
    });
    expect(getState().library.collectionFilter).toBe("reads");
    expect(input.value).toBe("reads");
    expect(getState().sessions.movie.browse.query).toBe("");
    expect(getState().sessions.movie.browse.status).toBe("idle");

    act(() => closeFavorites());
    act(() => openFavorites());
    expect(getState().library.collectionFilter).toBe("");
    expect(input.value).toBe("");
  });

  it("clears the My Saved filter when leaving and reopening the page", () => {
    act(() => openLibrary());
    const { container } = render(<Header domain="movie" />);
    const input = container.querySelector<HTMLInputElement>("#searchInput");
    const button = container.querySelector<HTMLButtonElement>("#searchBtn");
    if (!input || !button) throw new Error("missing search bar");
    input.value = "dune";
    act(() => {
      fireEvent.click(button);
    });
    expect(getState().library.itemFilter).toBe("dune");

    act(() => closeLibrary());
    act(() => openLibrary());
    expect(getState().library.itemFilter).toBe("");
    expect(input.value).toBe("");
  });

  it("applies the My Searches name filter on Search without loading content", () => {
    act(() => openSearches());
    const { container } = render(<Header domain="movie" />);
    const input = container.querySelector<HTMLInputElement>("#searchInput");
    const button = container.querySelector<HTMLButtonElement>("#searchBtn");
    if (!input || !button) throw new Error("missing search bar");
    input.value = "  dream  ";

    act(() => {
      fireEvent.click(button);
    });

    expect(getState().searches.nameFilter).toBe("dream");
    expect(input.value).toBe("dream");
    expect(getState().sessions.movie.browse.query).toBe("");
  });

  it("starts My Searches with an empty search box and clears the filter on reopen", () => {
    setState((state) => ({
      ...state,
      view: "browse",
      sessions: {
        ...state.sessions,
        movie: {
          ...state.sessions.movie,
          browse: { ...state.sessions.movie.browse, query: "dune" },
        },
      },
    }));
    const { container } = render(<Header domain="movie" />);
    const input = container.querySelector<HTMLInputElement>("#searchInput");
    const button = container.querySelector<HTMLButtonElement>("#searchBtn");
    if (!input || !button) throw new Error("missing search bar");
    expect(input.value).toBe("dune");

    act(() => openSearches());
    expect(input.value).toBe("");

    input.value = "dream";
    act(() => {
      fireEvent.click(button);
    });
    expect(getState().searches.nameFilter).toBe("dream");

    act(() => closeSearches());
    act(() => openSearches());
    expect(getState().searches.nameFilter).toBe("");
    expect(input.value).toBe("");
  });

  it("keeps only the quick actions on Settings", () => {
    act(() => openSettings());
    const { container } = render(<Header domain="movie" />);
    expect(parts(container)).toEqual({
      search: false,
      searchButton: false,
      ai: false,
      surprise: false,
      backdrop: true,
      profile: true,
    });
  });
});
