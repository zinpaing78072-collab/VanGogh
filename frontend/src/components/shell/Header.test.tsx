import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  focusCollection,
  openFavorites,
  openLibrary,
  openSearches,
  openSettings,
  resetSearches,
} from "../../app/actions";
import { resetStore } from "../../app/store";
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
